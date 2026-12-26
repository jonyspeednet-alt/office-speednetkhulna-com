import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import apiClient from "../config/axiosConfig";
import { getUserProfile, getProfileHistory, getProfilePresence } from "../services/profileService";
import { changePassword } from "../services/authService";
import { revealEmployeeBiometricPin } from "../services/employeeService";
import ImageWithFallback from "../components/ImageWithFallback";
import EmployeeQRModal from "../components/EmployeeQRModal";
import ProfilePresenceCard from "../components/ProfilePresenceCard";
import { normalizeOfficeName } from "../constants/branches";
import "../styles/Profile.css";

const DHAKA_TZ = "Asia/Dhaka";

const BN_MONTHS = [
  "জানুয়ারি",
  "ফেব্রুয়ারি",
  "মার্চ",
  "এপ্রিল",
  "মে",
  "জুন",
  "জুলাই",
  "আগস্ট",
  "সেপ্টেম্বর",
  "অক্টোবর",
  "নভেম্বর",
  "ডিসেম্বর",
];

const HISTORY_FIELD_LABELS = {
  full_name: "নাম",
  father_name: "পিতার নাম",
  email: "ইমেইল",
  phone: "ফোন নম্বর",
  emergency_phone: "জরুরি নম্বর",
  designation: "পদবি",
  department: "বিভাগ",
  work_location: "অফিস শাখা",
  blood_group: "রক্তের গ্রুপ",
  employment_type: "চাকরির ধরন",
  joining_date: "যোগদানের তারিখ",
  status: "অবস্থা",
  role: "রোল",
  role_id: "রোল",
  employee_id: "কর্মী আইডি",
  office_start_time: "অফিস শুরু",
  office_end_time: "অফিস শেষ",
  grace_period_minutes: "গ্রেস টাইম",
  is_night_shift: "নাইট শিফট",
  exclude_from_attendance: "হাজিরা থেকে বাদ",
  exclude_from_payroll: "পেরোল থেকে বাদ",
  reporting_manager: "রিপোর্টিং ম্যানেজার",
  leave_approver_id: "প্রাথমিক অনুমোদনকারী",
  final_leave_approver_id: "চূড়ান্ত অনুমোদনকারী",
  nid_number: "এনআইডি নম্বর",
  nid_pic: "এনআইডি ছবি",
  present_address: "বর্তমান ঠিকানা",
  permanent_address: "স্থায়ী ঠিকানা",
  profile_pic: "প্রোফাইল ছবি",
  biometric_pin: "বায়োমেট্রিক পিন",
};

const getDhakaCurrentYear = () => {
  try {
    const y = new Intl.DateTimeFormat("en-CA", {
      timeZone: DHAKA_TZ,
      year: "numeric",
    }).format(new Date());
    return Number(y) || new Date().getUTCFullYear();
  } catch {
    return new Date().getFullYear();
  }
};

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

const toCalendarUtcMs = (value) => {
  if (!value) return NaN;
  if (typeof value === "string") {
    const m = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return NaN;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: DHAKA_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
  const [y, mo, day] = parts.split("-").map(Number);
  return Date.UTC(y, mo - 1, day);
};

const formatDateShort = (value) => {
  const ms = toCalendarUtcMs(value);
  if (Number.isNaN(ms)) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(ms));
};

const formatDateTime = (value) => {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: DHAKA_TZ,
  }).format(d);
};

const formatShiftTime = (timeStr) => {
  if (!timeStr) return "";
  const [hStr, mStr] = String(timeStr).split(":");
  const h = parseInt(hStr, 10);
  if (Number.isNaN(h) || !mStr) return "";
  const ampm = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 || 12;
  return `${String(h12).padStart(2, "0")}:${mStr.slice(0, 2)} ${ampm}`;
};

const formatShiftRange = (start, end) => {
  const s = formatShiftTime(start || "09:30:00");
  const e = formatShiftTime(end || "19:30:00");
  if (!s || !e) return "09:30 AM – 07:30 PM";
  return `${s} – ${e}`;
};

const computeTenureText = (joiningDate) => {
  const startMs = toCalendarUtcMs(joiningDate);
  if (Number.isNaN(startMs)) return null;
  const todayMs = toCalendarUtcMs(new Date());
  if (startMs > todayMs) return null;

  const s = new Date(startMs);
  const n = new Date(todayMs);
  let years = n.getUTCFullYear() - s.getUTCFullYear();
  let months = n.getUTCMonth() - s.getUTCMonth();
  if (n.getUTCDate() < s.getUTCDate()) months -= 1;
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  if (years < 0) return null;
  if (years === 0 && months === 0) return "১ মাসের কম";
  if (years === 0) return `${months} মাস`;
  if (months === 0) return `${years} বছর`;
  return `${years} বছর ${months} মাস`;
};

const getLeaveRowDays = (leave) => {
  if (parseInt(leave.leave_type_id, 10) === 3) return "0.5";
  const startMs = toCalendarUtcMs(leave.start_date);
  const endMs = toCalendarUtcMs(leave.end_date);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) return "—";
  const ONE_DAY_MS = 86_400_000;
  let days = 0;
  // Universal Friday Weekly Off (getUTCDay() === 5)
  for (let ms = startMs; ms <= endMs; ms += ONE_DAY_MS) {
    if (new Date(ms).getUTCDay() !== 5) days += 1;
  }
  return String(days);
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

const BiometricPin = ({ employeeId, pinSet }) => {
  const [pin, setPin] = useState(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(null);

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (pin === null) return;
    const timer = setTimeout(() => setPin(null), 30000);
    return () => clearTimeout(timer);
  }, [pin]);

  const reveal = async () => {
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError("");
    try {
      const value = await revealEmployeeBiometricPin(employeeId, controller.signal);
      if (controller.signal.aborted) return;
      setPin(value);
      if (value === null) setError("কোনো পিন সেট করা নেই।");
    } catch {
      if (!controller.signal.aborted) setError("পিন লোড করা যায়নি।");
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  };

  return (
    <div className="pf-biometric">
      <i className="fas fa-fingerprint" aria-hidden="true"></i>
      <span>বায়োমেট্রিক পিন: <strong>{pinSet ? "সেট আছে" : "সেট নেই"}</strong></span>
      {pinSet && (
        <button
          type="button"
          className="pf-inline-btn"
          disabled={pending}
          onClick={pin === null ? reveal : () => setPin(null)}
        >
          {pending ? "লোড হচ্ছে..." : pin === null ? "পিন দেখুন" : "লুকান"}
        </button>
      )}
      {pin !== null && <code className="pf-pin-code">{pin}</code>}
      {error && <span role="alert" className="pf-inline-error">{error}</span>}
    </div>
  );
};

const Profile = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();

  // Server-authoritative logged-in user & permissions (shares cache with Employees/Sidebar)
  const { data: meData } = useQuery({
    queryKey: ["me"],
    queryFn: async () => (await apiClient.get("/api/auth/me")).data,
    staleTime: 1000 * 60 * 5,
    retry: false,
  });

  const {
    data: presenceData,
    isFetching: presenceFetching,
    refetch: refetchPresence,
  } = useQuery({
    queryKey: ["profilePresence", id || "self"],
    queryFn: () => getProfilePresence(id || null),
    staleTime: 20000,
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
    retry: false,
  });

  const cachedLocalUser = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem("user") || "{}");
    } catch {
      return {};
    }
  }, []);

  const currentUser = meData?.user || cachedLocalUser;
  const currentUserId = Number(currentUser?.id || 0);

  const [initialLoading, setInitialLoading] = useState(true);
  const [leavesRefreshing, setLeavesRefreshing] = useState(false);
  const [profileData, setProfileData] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [activeTab, setActiveTab] = useState(() =>
    location.hash === "#password" ? "security" : "overview"
  );
  const [filters, setFilters] = useState(() => ({
    month: "",
    year: getDhakaCurrentYear(),
  }));

  const [pwForm, setPwForm] = useState({ current: "", newPass: "", confirm: "" });
  const [pwLoading, setPwLoading] = useState(false);
  const [pwError, setPwError] = useState("");
  const [pwSuccess, setPwSuccess] = useState("");
  const [pwShow, setPwShow] = useState({ current: false, newPass: false, confirm: false });

  const [showQRModal, setShowQRModal] = useState(false);
  const [showNidModal, setShowNidModal] = useState(false);
  const [historyData, setHistoryData] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [nidRevealed, setNidRevealed] = useState(false);
  const [copiedField, setCopiedField] = useState("");

  const fetchSeqRef = useRef(0);
  const loadedTargetKeyRef = useRef(null);
  const copyTimerRef = useRef(null);

  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
  }, []);

  // Reset per-profile ephemeral state whenever target profile route changes
  useEffect(() => {
    setHistoryData(null);
    setHistoryLoading(false);
    setNidRevealed(false);
    setShowNidModal(false);
    setShowQRModal(false);
    setCopiedField("");
    setPwForm({ current: "", newPass: "", confirm: "" });
    setPwError("");
    setPwSuccess("");
    setFilters({ month: "", year: getDhakaCurrentYear() });
    setActiveTab(location.hash === "#password" ? "security" : "overview");
  }, [id, location.hash]);

  // Escape key closes NID lightbox modal
  useEffect(() => {
    if (!showNidModal) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") setShowNidModal(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showNidModal]);

  const goBackToEmployees = () => {
    const pid = id || profileData?.user?.id;
    try {
      if (pid) sessionStorage.setItem("employees-highlight", String(pid));
    } catch {
      /* ignore */
    }
    const cameFromEmployees =
      location.state?.from === "/employees" ||
      (document.referrer && document.referrer.includes("/employees"));
    if (cameFromEmployees && window.history.length > 1 && location.key !== "default") {
      navigate(-1);
    } else {
      navigate("/employees", { state: pid ? { highlightId: String(pid) } : undefined });
    }
  };

  const fetchProfile = useCallback(
    async ({ silent = false } = {}) => {
      const seq = ++fetchSeqRef.current;
      const targetKey = String(id || "self");
      const sameProfileAlreadyLoaded = loadedTargetKeyRef.current === targetKey;

      if (silent || sameProfileAlreadyLoaded) {
        setLeavesRefreshing(true);
      } else {
        setInitialLoading(true);
        setProfileData(null);
      }
      setLoadError(null);

      try {
        const data = await getUserProfile(id, filters.month, filters.year);
        if (seq !== fetchSeqRef.current) return;
        loadedTargetKeyRef.current = targetKey;
        setProfileData(data);
      } catch (error) {
        if (seq !== fetchSeqRef.current) return;
        const status = Number(error?.response?.status || 0);
        if (!error?.response) setLoadError({ kind: "network", message: error?.message || "" });
        else if (status === 404) setLoadError({ kind: "notfound" });
        else if (status === 403)
          setLoadError({ kind: "forbidden", message: error?.response?.data?.message || "" });
        else setLoadError({ kind: "server", message: error?.response?.data?.message || "" });
        if (!sameProfileAlreadyLoaded) setProfileData(null);
      } finally {
        if (seq === fetchSeqRef.current) {
          setInitialLoading(false);
          setLeavesRefreshing(false);
        }
      }
    },
    [filters.month, filters.year, id]
  );

  useEffect(() => {
    fetchProfile();
  }, [fetchProfile]);

  useEffect(() => {
    const handleProfileUpdated = (e) => {
      if (!e?.detail?.id || String(e.detail.id) === String(id)) {
        setHistoryData(null);
        fetchProfile({ silent: true });
      }
    };
    window.addEventListener("profile-updated", handleProfileUpdated);
    return () => window.removeEventListener("profile-updated", handleProfileUpdated);
  }, [fetchProfile, id]);

  useEffect(() => {
    if (location.state?.updated) {
      setHistoryData(null);
      fetchProfile({ silent: true });
    }
  }, [fetchProfile, location.state?.updated]);

  // Fetch Change History lazily on tab open, cancelling stale results on profile switch
  useEffect(() => {
    if (activeTab !== "history" || historyData) return;
    const pid = id || profileData?.user?.id;
    if (!pid) return;
    let cancelled = false;
    setHistoryLoading(true);
    getProfileHistory(pid)
      .then((d) => {
        if (!cancelled) setHistoryData(d);
      })
      .catch(() => {
        if (!cancelled) setHistoryData({ history: [], audit: [] });
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, historyData, id, profileData?.user?.id]);

  // Deep-link: /profile/:id#password opens Security tab only for own profile
  useEffect(() => {
    if (location.hash !== "#password" || !profileData) return;
    const owner = Number(profileData.user?.id) === currentUserId;
    setActiveTab(owner ? "security" : "overview");
  }, [currentUserId, location.hash, profileData]);

  const copyText = async (key, txt) => {
    if (!txt) return;
    const ok = await copyToClipboard(txt);
    if (!ok) return;
    setCopiedField(key);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedField(""), 1600);
  };

  if (initialLoading) {
    return (
      <div className="pf-shell">
        <div className="pf-state-card">
          <div className="spinner-border text-primary" role="status" aria-hidden="true"></div>
          <p className="pf-state-title">প্রোফাইল লোড হচ্ছে...</p>
          <p className="pf-state-sub">কর্মীর তথ্য ও ছুটির হিসাব আনা হচ্ছে</p>
        </div>
      </div>
    );
  }

  if (!profileData) {
    const kind = loadError?.kind || "notfound";
    const card =
      kind === "forbidden"
        ? {
            code: "403",
            title: "দেখার অনুমতি নেই",
            text: loadError?.message || "এই কর্মীর প্রোফাইল দেখার অনুমতি আপনার নেই।",
          }
        : kind === "network"
          ? {
              code: "!",
              title: "নেটওয়ার্ক সমস্যা",
              text: "সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি। ইন্টারনেট যাচাই করে আবার চেষ্টা করুন।",
            }
          : kind === "server"
            ? {
                code: "500",
                title: "সার্ভার ত্রুটি",
                text: loadError?.message || "প্রোফাইল লোড করা সম্ভব হয়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।",
              }
            : {
                code: "404",
                title: "প্রোফাইল পাওয়া যায়নি",
                text: "এই কর্মীর তথ্য সিস্টেমে পাওয়া যায়নি বা মুছে ফেলা হয়েছে।",
              };

    return (
      <div className="pf-shell">
        <div className="pf-state-card">
          <div className="pf-state-code">{card.code}</div>
          <h2 className="pf-state-title">{card.title}</h2>
          <p className="pf-state-sub">{card.text}</p>
          <div className="pf-state-actions">
            <button type="button" onClick={() => fetchProfile()} className="pf-btn">
              <i className="fas fa-rotate" aria-hidden="true"></i>
              আবার চেষ্টা করুন
            </button>
            <button type="button" onClick={goBackToEmployees} className="pf-btn is-primary">
              <i className="fas fa-arrow-left" aria-hidden="true"></i>
              কর্মী তালিকায় ফিরুন
            </button>
          </div>
        </div>
      </div>
    );
  }

  const { user, filteredTotalDays, viewerAccess } = profileData;
  const leaves = profileData.leaves || [];

  const isAllAccess = Boolean(
    currentUser?.all_access ||
      currentUser?.permissions?.all_access ||
      currentUser?.permissions?.["system.all_access"] ||
      ["super admin", "superadmin"].includes(String(currentUser?.role || "").trim().toLowerCase())
  );

  const hasPermission = (perm) => {
    if (isAllAccess) return true;
    return Boolean(
      currentUser?.permissions?.[perm] || currentUser?.[perm]
    );
  };

  const canEditOwnProfile =
    typeof viewerAccess?.isOwnProfile === "boolean"
      ? viewerAccess.isOwnProfile
      : Number(user?.id) === currentUserId;

  const canManageUsers =
    hasPermission("users.manage") || hasPermission("p_manage_users");

  const canCreateEditEmployee =
    hasPermission("employees.create_edit") ||
    hasPermission("p_employee_create_edit") ||
    hasPermission("users.edit.any") ||
    hasPermission("p_edit_any_profile") ||
    canManageUsers;

  const canGenerateAppointment =
    hasPermission("appointment_letters.generate") ||
    hasPermission("p_appointment_letter") ||
    canManageUsers;

  const canViewHistory =
    canEditOwnProfile ||
    canCreateEditEmployee ||
    hasPermission("p_employees") ||
    hasPermission("employees.view");

  const canViewEmployeeId =
    typeof viewerAccess?.canViewEmployeeId === "boolean"
      ? viewerAccess.canViewEmployeeId
      : canEditOwnProfile ||
        canManageUsers ||
        hasPermission("users.edit.any") ||
        hasPermission("p_edit_any_profile") ||
        hasPermission("p_employees");

  const canViewRestricted =
    typeof viewerAccess?.canViewRestricted === "boolean"
      ? viewerAccess.canViewRestricted
      : canEditOwnProfile || canManageUsers;

  const canViewLeaves =
    typeof viewerAccess?.canViewLeaves === "boolean" ? viewerAccess.canViewLeaves : true;

  const canViewAttendance =
    hasPermission("attendance.view") ||
    hasPermission("p_attendance") ||
    hasPermission("attendance.manage") ||
    canManageUsers;

  const displayId = user?.employee_id || user?.emp_id;
  const isActiveUser = user?.status
    ? String(user.status).toLowerCase() === "active"
    : Boolean(user?.can_take_action);
  const statusText = isActiveUser ? "সক্রিয়" : "নিষ্ক্রিয়";

  const tenureText = computeTenureText(user?.joining_date);
  const joiningText = formatDateShort(user?.joining_date);

  const nidDigits = String(user?.nid_number || "").replace(/\D/g, "");
  const nidLast4 = nidDigits.slice(-4);
  const nidMasked = user?.nid_number ? `****-****-${nidLast4 || "----"}` : "";
  const nidUrl = resolveUploadUrl(user?.nid_pic);

  const pendingApprovalsTotal =
    (user.pending_leave_approvals || 0) + (user.pending_late_approvals || 0);

  const approvedCount = leaves.filter((l) => l.status === "Approved").length;
  const pendingCount = leaves.filter((l) => l.status === "Pending" || !l.status).length;

  const pwChecks = {
    len8: (pwForm.newPass || "").length >= 8,
    number: /\d/.test(pwForm.newPass || ""),
    mixed: /[a-z]/.test(pwForm.newPass || "") && /[A-Z]/.test(pwForm.newPass || ""),
    len12: (pwForm.newPass || "").length >= 12,
  };
  const pwScore = [pwChecks.len8, pwChecks.number, pwChecks.mixed, pwChecks.len12].filter(Boolean).length;
  const pwScoreLabels = ["দুর্বল", "মোটামুটি", "ভালো", "শক্তিশালী"];
  const pwBarClasses = ["is-weak", "is-fair", "is-good", "is-strong"];

  const currentDhakaYear = getDhakaCurrentYear();
  const yearOptions = [currentDhakaYear, currentDhakaYear - 1, currentDhakaYear - 2];

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    setPwError("");
    setPwSuccess("");

    if (pwForm.newPass !== pwForm.confirm) {
      setPwError("নতুন পাসওয়ার্ড ও কনফার্ম পাসওয়ার্ড মিলছে না।");
      return;
    }
    if (pwForm.newPass.length < 8) {
      setPwError("নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।");
      return;
    }

    setPwLoading(true);
    try {
      await changePassword(pwForm.current, pwForm.newPass);
      setPwSuccess("পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে।");
      setPwForm({ current: "", newPass: "", confirm: "" });
    } catch (err) {
      setPwError(err?.message || "পাসওয়ার্ড পরিবর্তন করা যায়নি।");
    } finally {
      setPwLoading(false);
    }
  };

  const renderLeaveStatus = (status) => {
    if (status === "Approved") {
      return (
        <span className="pf-tag is-success">
          <i className="fas fa-check" aria-hidden="true"></i>
          অনুমোদিত
        </span>
      );
    }
    if (status === "Rejected") {
      return (
        <span className="pf-tag is-danger">
          <i className="fas fa-xmark" aria-hidden="true"></i>
          বাতিল
        </span>
      );
    }
    return (
      <span className="pf-tag is-warn">
        <i className="fas fa-clock" aria-hidden="true"></i>
        অপেক্ষমাণ
      </span>
    );
  };

  return (
    <div className="pf-shell">
      {/* Top Bar: Breadcrumb + HR Quick Links */}
      <div className="pf-topbar">
        <button type="button" onClick={goBackToEmployees} className="pf-back-link">
          <i className="fas fa-arrow-left" aria-hidden="true"></i>
          <span>কর্মী তালিকায় ফিরুন</span>
        </button>

        {!canEditOwnProfile && canViewAttendance && (
          <div className="pf-quick-links">
            <button
              type="button"
              className="pf-btn is-sm"
              onClick={() => navigate("/attendance")}
            >
              <i className="fas fa-calendar-check" aria-hidden="true"></i>
              <span>হাজিরা</span>
            </button>
            <button
              type="button"
              className="pf-btn is-sm"
              onClick={() => navigate("/attendance/door-logs")}
            >
              <i className="fas fa-door-open" aria-hidden="true"></i>
              <span>ডোর লগ</span>
            </button>
          </div>
        )}
      </div>

      {/* Single-Elevation Identity Header */}
      <header className="pf-card pf-hero">
        <div className="pf-hero-main">
          <div className="pf-identity">
            <div className="pf-avatar-wrap">
              <ImageWithFallback
                src={resolveUploadUrl(user.profile_pic)}
                fallbackName={user.full_name}
                alt={user.full_name}
                className="pf-avatar"
              />
              <span
                className={`pf-status-dot-badge ${isActiveUser ? "is-active" : "is-inactive"}`}
                title={statusText}
                aria-hidden="true"
              ></span>
            </div>

            <div className="pf-identity-body">
              <div className="pf-name-line">
                <h1 className="pf-name">{user.full_name}</h1>
                <span className={`pf-tag ${isActiveUser ? "is-success" : "is-danger"}`}>
                  {statusText}
                </span>
                {presenceData && (
                  <span
                    className={`pf-live-badge is-${presenceData.status || "offline"}`}
                    title={
                      presenceData.status === "online"
                        ? "এখন অনলাইনে আছেন"
                        : presenceData.status === "idle"
                          ? "আইডল অবস্থায় আছেন"
                          : presenceData.last_seen_at
                            ? `শেষ দেখা: ${formatDateTime(presenceData.last_seen_at)}`
                            : "অফলাইন"
                    }
                  >
                    <span className={`pf-presence-dot is-${presenceData.status || "offline"}`} aria-hidden="true" />
                    <span>
                      {presenceData.status === "online"
                        ? "অনলাইন"
                        : presenceData.status === "idle"
                          ? "আইডল"
                          : "অফলাইন"}
                    </span>
                  </span>
                )}
                {presenceData?.detailed && presenceData?.has_alert && (
                  <button
                    type="button"
                    className="pf-tag is-danger pf-alert-jump-btn"
                    onClick={() => setActiveTab("sessions")}
                    title="একাধিক ডিভাইস/আইপি বা শেয়ার্ড ডিভাইস সনাক্ত হয়েছে"
                  >
                    একাধিক লগইন সতর্কতা
                  </button>
                )}
              </div>

              <div className="pf-submeta">
                <span>
                  <i className="fas fa-briefcase" aria-hidden="true"></i>
                  {user.designation || "স্টাফ"}
                </span>
                <span className="pf-sep" aria-hidden="true">·</span>
                <span>
                  <i className="fas fa-building" aria-hidden="true"></i>
                  {user.department || "সাধারণ"}
                </span>
                <span className="pf-sep" aria-hidden="true">·</span>
                <span>
                  <i className="fas fa-location-dot" aria-hidden="true"></i>
                  {normalizeOfficeName(user.work_location) || "অফিস নির্ধারিত নয়"}
                </span>
              </div>

              <div className="pf-id-row">
                {canViewEmployeeId && displayId && (
                  <div className="pf-id-box">
                    <span className="pf-id-label">আইডি:</span>
                    <code className="pf-id-value">{displayId}</code>
                    <button
                      type="button"
                      className="pf-inline-btn"
                      onClick={() => copyText("empId", displayId)}
                      title="কর্মী আইডি কপি করুন"
                      aria-label="কর্মী আইডি কপি করুন"
                    >
                      <i
                        className={`fas fa-${copiedField === "empId" ? "check" : "copy"}`}
                        aria-hidden="true"
                      ></i>
                      <span>{copiedField === "empId" ? "কপি হয়েছে" : "কপি"}</span>
                    </button>
                  </div>
                )}

                {typeof user.device_pin_set === "boolean" && (
                  <BiometricPin key={user.id} employeeId={user.id} pinSet={user.device_pin_set} />
                )}
              </div>
            </div>
          </div>

          {/* Action Toolbar */}
          <div className="pf-actions">
            {canEditOwnProfile && (
              <button
                type="button"
                onClick={() => navigate("/my-attendance")}
                className="pf-btn"
              >
                <i className="fas fa-fingerprint" aria-hidden="true"></i>
                <span>আমার হাজিরা</span>
              </button>
            )}

            {canEditOwnProfile &&
              (user.is_leave_approver ||
                hasPermission("leave.manage") ||
                hasPermission("p_manage_leaves")) && (
                <button
                  type="button"
                  onClick={() => navigate("/manage-leaves")}
                  className="pf-btn is-warn"
                >
                  <i className="fas fa-clipboard-check" aria-hidden="true"></i>
                  <span>ছুটি ও লেট অনুমোদন</span>
                  {pendingApprovalsTotal > 0 && (
                    <span className="pf-count-badge">{pendingApprovalsTotal}</span>
                  )}
                </button>
              )}

            {(canEditOwnProfile || canCreateEditEmployee) && (
              <button
                type="button"
                onClick={() =>
                  navigate(`/edit-employee/${user.id}`, {
                    state: { from: location.pathname },
                  })
                }
                className="pf-btn is-primary"
              >
                <i className="fas fa-user-pen" aria-hidden="true"></i>
                <span>প্রোফাইল এডিট</span>
              </button>
            )}

            {canGenerateAppointment && (
              <button
                type="button"
                onClick={() =>
                  navigate("/appointment-generator", {
                    state: {
                      from: location.pathname,
                      full_name: user.full_name,
                      employee_id: user.employee_id,
                      father_name: user.father_name,
                      designation: user.designation,
                      department: user.department,
                      joining_date: user.joining_date,
                      nid_number: user.nid_number,
                      present_address: user.present_address,
                      permanent_address: user.permanent_address,
                      reporting_manager: user.reporting_manager,
                      work_location: user.work_location,
                      employment_type: user.employment_type,
                    },
                  })
                }
                className="pf-btn"
              >
                <i className="fas fa-file-signature" aria-hidden="true"></i>
                <span>নিয়োগপত্র</span>
              </button>
            )}

            {canViewEmployeeId && (
              <button
                type="button"
                onClick={() => setShowQRModal(true)}
                className="pf-btn"
                title="ডিজিটাল আইডি ও QR কার্ড দেখুন"
              >
                <i className="fas fa-qrcode" aria-hidden="true"></i>
                <span>QR কার্ড</span>
              </button>
            )}
          </div>
        </div>

        {/* Metadata Strip */}
        <div className="pf-meta-strip">
          <div className="pf-meta-item">
            <span className="pf-meta-label">যোগদানের তারিখ</span>
            <span className="pf-meta-value pf-num">
              {joiningText}
              {tenureText ? ` · ${tenureText}` : ""}
            </span>
          </div>

          {user.employment_type && (
            <div className="pf-meta-item">
              <span className="pf-meta-label">চাকরির ধরন</span>
              <span className="pf-meta-value">{user.employment_type}</span>
            </div>
          )}

          {user.reporting_manager && (
            <div className="pf-meta-item">
              <span className="pf-meta-label">রিপোর্টিং ম্যানেজার</span>
              <span className="pf-meta-value">{user.reporting_manager}</span>
            </div>
          )}

          {user.leave_approver_name && (
            <div className="pf-meta-item">
              <span className="pf-meta-label">প্রাথমিক অনুমোদনকারী</span>
              <span className="pf-meta-value">{user.leave_approver_name}</span>
            </div>
          )}

          {user.final_leave_approver_name && (
            <div className="pf-meta-item">
              <span className="pf-meta-label">চূড়ান্ত অনুমোদনকারী</span>
              <span className="pf-meta-value">{user.final_leave_approver_name}</span>
            </div>
          )}
        </div>
      </header>

      {/* Section Tabs */}
      <nav className="pf-tabs" role="tablist" aria-label="প্রোফাইল বিভাগসমূহ">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "overview"}
          className={`pf-tab ${activeTab === "overview" ? "is-active" : ""}`}
          onClick={() => setActiveTab("overview")}
        >
          <i className="fas fa-chart-pie" aria-hidden="true"></i>
          <span>সারসংক্ষেপ</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "details"}
          className={`pf-tab ${activeTab === "details" ? "is-active" : ""}`}
          onClick={() => setActiveTab("details")}
        >
          <i className="fas fa-user-shield" aria-hidden="true"></i>
          <span>ব্যক্তিগত ও NID</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "leaves"}
          className={`pf-tab ${activeTab === "leaves" ? "is-active" : ""}`}
          onClick={() => setActiveTab("leaves")}
        >
          <i className="fas fa-calendar-check" aria-hidden="true"></i>
          <span>ছুটির হিসাব</span>
        </button>

        {canViewHistory && (
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "history"}
            className={`pf-tab ${activeTab === "history" ? "is-active" : ""}`}
            onClick={() => setActiveTab("history")}
          >
            <i className="fas fa-clock-rotate-left" aria-hidden="true"></i>
            <span>পরিবর্তনের ইতিহাস</span>
          </button>
        )}

        {presenceData?.detailed && (
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "sessions"}
            className={`pf-tab ${activeTab === "sessions" ? "is-active" : ""}`}
            onClick={() => setActiveTab("sessions")}
          >
            <i className="fas fa-desktop" aria-hidden="true"></i>
            <span>সক্রিয় ডিভাইস</span>
            {Number(presenceData.active_sessions || 0) > 0 && (
              <span className={`pf-tab-count ${presenceData.has_alert ? "is-danger" : ""}`}>
                {presenceData.active_sessions}
              </span>
            )}
          </button>
        )}

        {canEditOwnProfile && (
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "security"}
            className={`pf-tab ${activeTab === "security" ? "is-active" : ""}`}
            onClick={() => setActiveTab("security")}
          >
            <i className="fas fa-key" aria-hidden="true"></i>
            <span>নিরাপত্তা</span>
          </button>
        )}
      </nav>

      {/* OVERVIEW TAB */}
      {activeTab === "overview" && (
        <div className="pf-overview-grid pf-fade">
          <section className="pf-card pf-panel">
            <div className="pf-panel-head">
              <div>
                <h2 className="pf-panel-title">ছুটির সারসংক্ষেপ</h2>
                <p className="pf-panel-sub">
                  {canViewLeaves
                    ? `${filters.year} সালের অনুমোদিত ও অপেক্ষমাণ ছুটির হিসাব`
                    : "শুধুমাত্র কর্মী নিজে, অনুমোদনকারী বা সুপার অ্যাডমিন দেখতে পারবেন"}
                </p>
              </div>
              {canViewLeaves && (
                <div className="pf-year-select-wrap">
                  {leavesRefreshing && (
                    <span className="spinner-border spinner-border-sm text-primary" role="status" aria-hidden="true"></span>
                  )}
                  <select
                    className="pf-select"
                    aria-label="বছর নির্বাচন করুন"
                    value={filters.year}
                    onChange={(e) => setFilters((f) => ({ ...f, year: Number(e.target.value) }))}
                  >
                    {yearOptions.map((y) => (
                      <option key={y} value={y}>
                        {y} সাল
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {canViewLeaves ? (
              <div className="pf-kpi-row">
                <div className="pf-kpi">
                  <span className="pf-kpi-label">মোট ছুটির দিন</span>
                  <strong className="pf-kpi-val is-brand pf-num">{filteredTotalDays}</strong>
                  <span className="pf-kpi-hint">শুক্রবার বাদে অনুমোদিত দিন</span>
                </div>
                <div className="pf-kpi">
                  <span className="pf-kpi-label">অনুমোদিত আবেদন</span>
                  <strong className="pf-kpi-val is-success pf-num">{approvedCount}</strong>
                  <span className="pf-kpi-hint">{filters.year} সালে</span>
                </div>
                <div className="pf-kpi">
                  <span className="pf-kpi-label">অপেক্ষমাণ আবেদন</span>
                  <strong className="pf-kpi-val is-warn pf-num">{pendingCount}</strong>
                  <span className="pf-kpi-hint">অনুমোদনের অপেক্ষায়</span>
                </div>
              </div>
            ) : (
              <div className="pf-empty-inline">
                <i className="fas fa-lock" aria-hidden="true"></i>
                <span>এই কর্মীর ছুটির তথ্য দেখার অনুমতি আপনার নেই।</span>
              </div>
            )}

            <div className="pf-divider"></div>

            <div className="pf-subhead">
              <h3 className="pf-subtitle">কর্মস্থল ও শিফটের তথ্য</h3>
            </div>

            <div className="pf-info-grid">
              <div className="pf-info-tile">
                <span className="pf-info-label">অফিস সময়</span>
                <div className="pf-info-val pf-num">
                  {formatShiftRange(user.office_start_time, user.office_end_time)}
                </div>
                {user.is_night_shift && (
                  <span className="pf-tag is-info pf-mt-xs">
                    <i className="fas fa-moon" aria-hidden="true"></i>
                    নাইট শিফট
                  </span>
                )}
              </div>

              <div className="pf-info-tile">
                <span className="pf-info-label">সাপ্তাহিক ছুটি</span>
                <div className="pf-info-val">শুক্রবার (সর্বজনীন)</div>
              </div>

              <div className="pf-info-tile">
                <span className="pf-info-label">গ্রেস টাইম</span>
                <div className="pf-info-val pf-num">
                  {user.grace_period_minutes != null ? `${user.grace_period_minutes} মিনিট` : "১০ মিনিট"}
                </div>
              </div>

              <div className="pf-info-tile">
                <span className="pf-info-label">অফিস শাখা</span>
                <div className="pf-info-val">
                  {normalizeOfficeName(user.work_location) || "—"}
                </div>
              </div>

              <div className="pf-info-tile">
                <span className="pf-info-label">পদবি</span>
                <div className="pf-info-val">{user.designation || "—"}</div>
              </div>

              <div className="pf-info-tile">
                <span className="pf-info-label">সিস্টেম রোল</span>
                <div className="pf-info-val">{user.role_name || user.role || "—"}</div>
              </div>
            </div>
          </section>

          {/* Contacts Panel */}
          <aside className="pf-card pf-panel">
            <div className="pf-panel-head">
              <div>
                <h2 className="pf-panel-title">যোগাযোগ ও জরুরি তথ্য</h2>
                <p className="pf-panel-sub">ফোন, ইমেইল, জরুরি নম্বর ও রক্তের গ্রুপ</p>
              </div>
            </div>

            <div className="pf-contact-list">
              <div className="pf-contact-item">
                <div className="pf-contact-icon is-brand">
                  <i className="fas fa-phone" aria-hidden="true"></i>
                </div>
                <div className="pf-contact-body">
                  <span className="pf-contact-label">ফোন নম্বর</span>
                  <div className="pf-contact-val pf-num">
                    {user.phone ? (
                      <a href={`tel:${user.phone}`} className="pf-link">
                        {user.phone}
                      </a>
                    ) : (
                      "দেওয়া নেই"
                    )}
                  </div>
                </div>
                {user.phone && (
                  <button
                    type="button"
                    className="pf-icon-btn"
                    onClick={() => copyText("phone", user.phone)}
                    title="ফোন নম্বর কপি করুন"
                    aria-label="ফোন নম্বর কপি করুন"
                  >
                    <i
                      className={`fas fa-${copiedField === "phone" ? "check is-ok" : "copy"}`}
                      aria-hidden="true"
                    ></i>
                  </button>
                )}
              </div>

              <div className="pf-contact-item">
                <div className="pf-contact-icon is-warn">
                  <i className="fas fa-phone-volume" aria-hidden="true"></i>
                </div>
                <div className="pf-contact-body">
                  <span className="pf-contact-label">জরুরি যোগাযোগ</span>
                  <div className="pf-contact-val pf-num">
                    {user.emergency_phone ? (
                      <a href={`tel:${user.emergency_phone}`} className="pf-link">
                        {user.emergency_phone}
                      </a>
                    ) : (
                      "দেওয়া নেই"
                    )}
                  </div>
                </div>
                {user.emergency_phone && (
                  <button
                    type="button"
                    className="pf-icon-btn"
                    onClick={() => copyText("emergency_phone", user.emergency_phone)}
                    title="জরুরি নম্বর কপি করুন"
                    aria-label="জরুরি নম্বর কপি করুন"
                  >
                    <i
                      className={`fas fa-${copiedField === "emergency_phone" ? "check is-ok" : "copy"}`}
                      aria-hidden="true"
                    ></i>
                  </button>
                )}
              </div>

              <div className="pf-contact-item">
                <div className="pf-contact-icon is-info">
                  <i className="fas fa-envelope" aria-hidden="true"></i>
                </div>
                <div className="pf-contact-body">
                  <span className="pf-contact-label">ইমেইল</span>
                  <div className="pf-contact-val pf-break">
                    {user.email ? (
                      <a href={`mailto:${user.email}`} className="pf-link">
                        {user.email}
                      </a>
                    ) : (
                      "দেওয়া নেই"
                    )}
                  </div>
                </div>
                {user.email && (
                  <button
                    type="button"
                    className="pf-icon-btn"
                    onClick={() => copyText("email", user.email)}
                    title="ইমেইল কপি করুন"
                    aria-label="ইমেইল কপি করুন"
                  >
                    <i
                      className={`fas fa-${copiedField === "email" ? "check is-ok" : "copy"}`}
                      aria-hidden="true"
                    ></i>
                  </button>
                )}
              </div>

              <div className="pf-contact-item">
                <div className="pf-contact-icon is-danger">
                  <i className="fas fa-droplet" aria-hidden="true"></i>
                </div>
                <div className="pf-contact-body">
                  <span className="pf-contact-label">রক্তের গ্রুপ</span>
                  <div className="pf-contact-val is-danger-text">
                    {user.blood_group || "অজানা"}
                  </div>
                </div>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* DETAILS TAB */}
      {activeTab === "details" && (
        <div className="pf-fade">
          {canViewRestricted ? (
            <>
              <div className="pf-notice-bar">
                <div className="pf-notice-text">
                  <i className="fas fa-shield-halved" aria-hidden="true"></i>
                  <span>সংরক্ষিত ও গোপনীয় ব্যক্তিগত তথ্য (শুধুমাত্র অনুমোদিত ব্যবহারকারীর জন্য)</span>
                </div>
                <span className="pf-tag is-warn">অনুমোদিত অ্যাক্সেস</span>
              </div>

              <div className="pf-two-col">
                {/* Identity & NID */}
                <section className="pf-card pf-panel">
                  <div className="pf-panel-head">
                    <div>
                      <h2 className="pf-panel-title">পরিচয় ও এনআইডি তথ্য</h2>
                      <p className="pf-panel-sub">পিতার নাম, এনআইডি নম্বর এবং ডকুমেন্ট কপি</p>
                    </div>
                  </div>

                  <div className="pf-detail-block">
                    <span className="pf-detail-label">পিতার নাম</span>
                    <div className="pf-detail-val">{user.father_name || "তথ্য দেওয়া নেই"}</div>
                  </div>

                  <div className="pf-detail-block">
                    <span className="pf-detail-label">জাতীয় পরিচয়পত্র (NID) নম্বর</span>
                    {user.nid_number ? (
                      <div className="pf-nid-row">
                        <code className="pf-nid-num">
                          {nidRevealed ? user.nid_number : nidMasked}
                        </code>
                        <div className="pf-nid-actions">
                          <button
                            type="button"
                            className="pf-btn is-sm"
                            onClick={() => setNidRevealed((v) => !v)}
                          >
                            <i
                              className={`fas fa-eye${nidRevealed ? "-slash" : ""}`}
                              aria-hidden="true"
                            ></i>
                            <span>{nidRevealed ? "লুকান" : "দেখুন"}</span>
                          </button>
                          <button
                            type="button"
                            className="pf-btn is-sm"
                            onClick={() =>
                              copyText("nid", nidRevealed ? user.nid_number : nidMasked)
                            }
                          >
                            <i
                              className={`fas fa-${copiedField === "nid" ? "check" : "copy"}`}
                              aria-hidden="true"
                            ></i>
                            <span>{copiedField === "nid" ? "কপি হয়েছে" : "কপি"}</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="pf-detail-val pf-muted">তথ্য দেওয়া নেই</div>
                    )}
                  </div>

                  {nidUrl ? (
                    <div className="pf-nid-preview">
                      <button
                        type="button"
                        className="pf-nid-img-trigger"
                        onClick={() => setShowNidModal(true)}
                        aria-label="এনআইডি ছবি বড় করে দেখুন"
                      >
                        <ImageWithFallback
                          src={nidUrl}
                          className="pf-nid-img"
                          alt="কর্মীর এনআইডি ডকুমেন্ট"
                          type="nid"
                        />
                      </button>
                      <div className="pf-nid-footer">
                        <span className="pf-nid-caption">এনআইডি স্ক্যান কপি</span>
                        <button
                          type="button"
                          className="pf-btn is-sm"
                          onClick={() => setShowNidModal(true)}
                        >
                          <i className="fas fa-expand" aria-hidden="true"></i>
                          <span>বড় করে দেখুন</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="pf-nid-empty">
                      <i className="fas fa-id-card" aria-hidden="true"></i>
                      <p>এনআইডি ছবি আপলোড করা হয়নি</p>
                      {(canEditOwnProfile || canCreateEditEmployee) && (
                        <button
                          type="button"
                          className="pf-btn is-sm is-primary"
                          onClick={() =>
                            navigate(`/edit-employee/${user.id}`, {
                              state: { from: location.pathname },
                            })
                          }
                        >
                          <i className="fas fa-upload" aria-hidden="true"></i>
                          <span>এনআইডি আপলোড করুন</span>
                        </button>
                      )}
                    </div>
                  )}
                </section>

                {/* Addresses */}
                <section className="pf-card pf-panel">
                  <div className="pf-panel-head">
                    <div>
                      <h2 className="pf-panel-title">ঠিকানার বিবরণ</h2>
                      <p className="pf-panel-sub">বর্তমান ও স্থায়ী ঠিকানা</p>
                    </div>
                  </div>

                  <div className="pf-detail-block">
                    <div className="pf-detail-top">
                      <span className="pf-detail-label">বর্তমান ঠিকানা</span>
                      {user.present_address && (
                        <button
                          type="button"
                          className="pf-inline-btn"
                          onClick={() => copyText("present", user.present_address)}
                        >
                          <i
                            className={`fas fa-${copiedField === "present" ? "check" : "copy"}`}
                            aria-hidden="true"
                          ></i>
                          <span>{copiedField === "present" ? "কপি হয়েছে" : "কপি"}</span>
                        </button>
                      )}
                    </div>
                    <p className="pf-detail-val">{user.present_address || "তথ্য দেওয়া নেই"}</p>
                  </div>

                  <div className="pf-detail-block">
                    <div className="pf-detail-top">
                      <span className="pf-detail-label">স্থায়ী ঠিকানা</span>
                      {user.permanent_address && (
                        <button
                          type="button"
                          className="pf-inline-btn"
                          onClick={() => copyText("permanent", user.permanent_address)}
                        >
                          <i
                            className={`fas fa-${copiedField === "permanent" ? "check" : "copy"}`}
                            aria-hidden="true"
                          ></i>
                          <span>{copiedField === "permanent" ? "কপি হয়েছে" : "কপি"}</span>
                        </button>
                      )}
                    </div>
                    <p className="pf-detail-val">{user.permanent_address || "তথ্য দেওয়া নেই"}</p>
                  </div>
                </section>
              </div>
            </>
          ) : (
            <div className="pf-card pf-locked-card">
              <i className="fas fa-user-lock" aria-hidden="true"></i>
              <h3>গোপনীয় প্রোফাইল অংশ</h3>
              <p>এই কর্মীর এনআইডি ও ঠিকানা দেখার অনুমতি আপনার নেই।</p>
            </div>
          )}
        </div>
      )}

      {/* LEAVES TAB */}
      {activeTab === "leaves" && (
        <section className="pf-card pf-panel pf-fade">
          <div className="pf-panel-head">
            <div>
              <h2 className="pf-panel-title">ছুটির ইতিহাস</h2>
              <p className="pf-panel-sub">
                {canViewLeaves
                  ? "পূর্ববর্তী সকল ছুটির আবেদন ও অনুমোদনের অবস্থা (শুক্রবার সাপ্তাহিক ছুটি বাদে)"
                  : "এই কর্মীর ছুটির তালিকা সংরক্ষিত"}
              </p>
            </div>

            {canViewLeaves && (
              <div className="pf-filter-group">
                {leavesRefreshing && (
                  <span
                    className="spinner-border spinner-border-sm text-primary"
                    role="status"
                    aria-label="লোড হচ্ছে"
                  ></span>
                )}
                <select
                  className="pf-select"
                  aria-label="মাস নির্বাচন করুন"
                  value={filters.month}
                  onChange={(e) => setFilters((f) => ({ ...f, month: e.target.value }))}
                >
                  <option value="">সকল মাস</option>
                  {BN_MONTHS.map((label, idx) => (
                    <option key={idx + 1} value={idx + 1}>
                      {label}
                    </option>
                  ))}
                </select>

                <select
                  className="pf-select"
                  aria-label="বছর নির্বাচন করুন"
                  value={filters.year}
                  onChange={(e) => setFilters((f) => ({ ...f, year: Number(e.target.value) }))}
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      {y} সাল
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {!canViewLeaves ? (
            <div className="pf-locked-inline">
              <i className="fas fa-lock" aria-hidden="true"></i>
              <p>শুধুমাত্র কর্মী নিজে, নির্ধারিত অনুমোদনকারী এবং সুপার অ্যাডমিন ছুটির ইতিহাস দেখতে পারবেন।</p>
            </div>
          ) : (
            <div className={`pf-table-wrap ${leavesRefreshing ? "is-busy" : ""}`}>
              <table className="pf-table pf-table-stack">
                <thead>
                  <tr>
                    <th>তারিখ</th>
                    <th>ছুটির ধরন</th>
                    <th>দিন</th>
                    <th>কারণ</th>
                    <th>অবস্থা</th>
                  </tr>
                </thead>
                <tbody>
                  {leaves.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="pf-table-empty">
                        <i className="fas fa-calendar-xmark" aria-hidden="true"></i>
                        <span>এই সময়ের মধ্যে কোনো ছুটির রেকর্ড পাওয়া যায়নি।</span>
                      </td>
                    </tr>
                  ) : (
                    leaves.map((leave) => (
                      <tr key={leave.id}>
                        <td data-label="তারিখ">
                          <div className="pf-cell">
                            <span className="pf-strong pf-num">{formatDateShort(leave.start_date)}</span>
                            <span className="pf-muted pf-num pf-block-sub">
                              থেকে {formatDateShort(leave.end_date)}
                            </span>
                          </div>
                        </td>
                        <td data-label="ছুটির ধরন">
                          <div className="pf-cell">
                            <span className="pf-tag is-neutral">{leave.type_name || "সাধারণ"}</span>
                          </div>
                        </td>
                        <td data-label="দিন">
                          <div className="pf-cell pf-strong pf-num">
                            {getLeaveRowDays(leave)} দিন
                          </div>
                        </td>
                        <td data-label="কারণ">
                          <div className="pf-cell pf-reason">{leave.reason || "—"}</div>
                        </td>
                        <td data-label="অবস্থা">
                          <div className="pf-cell">{renderLeaveStatus(leave.status)}</div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* HISTORY TAB */}
      {activeTab === "history" && canViewHistory && (
        <section className="pf-card pf-panel pf-fade">
          <div className="pf-panel-head">
            <div>
              <h2 className="pf-panel-title">পরিবর্তনের ইতিহাস</h2>
              <p className="pf-panel-sub">কে, কখন এবং কোন তথ্য পরিবর্তন করেছেন (পূর্বের → নতুন মান)</p>
            </div>
          </div>

          {historyLoading ? (
            <div className="pf-locked-inline">
              <div className="spinner-border spinner-border-sm text-primary" role="status" aria-hidden="true"></div>
              <p>পরিবর্তনের ইতিহাস লোড হচ্ছে...</p>
            </div>
          ) : (historyData?.history || []).length === 0 ? (
            <div className="pf-locked-inline">
              <i className="fas fa-clipboard-list" aria-hidden="true"></i>
              <p>এখনও কোনো পরিবর্তনের রেকর্ড নেই। ভবিষ্যতের সকল পরিবর্তন এখানে সংরক্ষিত হবে।</p>
            </div>
          ) : (
            <div className="pf-table-wrap">
              <table className="pf-table pf-table-stack">
                <thead>
                  <tr>
                    <th>সময়</th>
                    <th>পরিবর্তনকারী</th>
                    <th>উৎস</th>
                    <th>পরিবর্তনসমূহ (আগে → পরে)</th>
                  </tr>
                </thead>
                <tbody>
                  {historyData.history.map((h) => (
                    <tr key={h.id}>
                      <td data-label="সময়">
                        <div className="pf-cell pf-strong pf-num">
                          {formatDateTime(h.created_at)}
                        </div>
                      </td>
                      <td data-label="পরিবর্তনকারী">
                        <div className="pf-cell">{h.changed_by_name || `#${h.changed_by || "?"}`}</div>
                      </td>
                      <td data-label="উৎস">
                        <div className="pf-cell">
                          <span className="pf-tag is-neutral">{h.change_source || "অ্যাডমিন"}</span>
                        </div>
                      </td>
                      <td data-label="পরিবর্তনসমূহ" className="pf-stack-full">
                        <div className="pf-cell pf-diff-list">
                          {(h.changes || []).map((c, idx) => (
                            <div key={idx} className="pf-diff-item">
                              <span className="pf-tag is-info">
                                {HISTORY_FIELD_LABELS[c.field] || c.field}
                              </span>
                              <span className="pf-diff-old">
                                {c.old == null || c.old === "" ? "—" : String(c.old).slice(0, 80)}
                              </span>
                              <i className="fas fa-arrow-right pf-diff-arrow" aria-hidden="true"></i>
                              <span className="pf-diff-new">
                                {c.new == null || c.new === "" ? "—" : String(c.new).slice(0, 80)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ACTIVE DEVICES / PRESENCE TAB */}
      {activeTab === "sessions" && presenceData?.detailed && (
        <div className="pf-fade">
          <ProfilePresenceCard
            userId={user.id}
            userName={user.full_name}
            presence={presenceData}
            isFetching={presenceFetching}
            onRefresh={refetchPresence}
          />
        </div>
      )}

      {/* SECURITY TAB */}
      {activeTab === "security" && canEditOwnProfile && (
        <div className="pf-security-wrap pf-fade">
          {presenceData?.detailed && (
            <ProfilePresenceCard
              userId={user.id}
              userName={user.full_name}
              presence={presenceData}
              isFetching={presenceFetching}
              onRefresh={refetchPresence}
            />
          )}
          <section id="password" className="pf-card pf-panel pf-security-card">
            <div className="pf-security-head">
              <div className="pf-security-icon">
                <i className="fas fa-lock" aria-hidden="true"></i>
              </div>
              <div>
                <h2 className="pf-panel-title">অ্যাকাউন্টের পাসওয়ার্ড পরিবর্তন</h2>
                <p className="pf-panel-sub">নিরাপত্তার জন্য শক্তিশালী ও গোপন পাসওয়ার্ড ব্যবহার করুন</p>
              </div>
            </div>

            {pwError && (
              <div className="pf-alert is-danger" role="alert">
                <i className="fas fa-circle-exclamation" aria-hidden="true"></i>
                <span>{pwError}</span>
              </div>
            )}

            {pwSuccess && (
              <div className="pf-alert is-success" role="status">
                <i className="fas fa-circle-check" aria-hidden="true"></i>
                <span>{pwSuccess}</span>
              </div>
            )}

            <form onSubmit={handlePasswordChange} className="pf-form">
              <div className="pf-field">
                <label className="pf-label" htmlFor="pf-pw-current">
                  বর্তমান পাসওয়ার্ড
                </label>
                <div className="pf-pw-input-wrap">
                  <input
                    id="pf-pw-current"
                    type={pwShow.current ? "text" : "password"}
                    className="pf-input"
                    placeholder="বর্তমান পাসওয়ার্ড লিখুন"
                    value={pwForm.current}
                    onChange={(e) => setPwForm((f) => ({ ...f, current: e.target.value }))}
                    required
                    autoComplete="current-password"
                  />
                  <button
                    type="button"
                    className="pf-pw-toggle"
                    onClick={() => setPwShow((s) => ({ ...s, current: !s.current }))}
                    aria-label={pwShow.current ? "পাসওয়ার্ড লুকান" : "পাসওয়ার্ড দেখুন"}
                  >
                    <i className={`fas fa-eye${pwShow.current ? "-slash" : ""}`} aria-hidden="true"></i>
                  </button>
                </div>
              </div>

              <div className="pf-field">
                <label className="pf-label" htmlFor="pf-pw-new">
                  নতুন পাসওয়ার্ড
                </label>
                <div className="pf-pw-input-wrap">
                  <input
                    id="pf-pw-new"
                    type={pwShow.newPass ? "text" : "password"}
                    className="pf-input"
                    placeholder="কমপক্ষে ৮ অক্ষরের নতুন পাসওয়ার্ড"
                    value={pwForm.newPass}
                    onChange={(e) => setPwForm((f) => ({ ...f, newPass: e.target.value }))}
                    required
                    minLength={8}
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    className="pf-pw-toggle"
                    onClick={() => setPwShow((s) => ({ ...s, newPass: !s.newPass }))}
                    aria-label={pwShow.newPass ? "পাসওয়ার্ড লুকান" : "পাসওয়ার্ড দেখুন"}
                  >
                    <i className={`fas fa-eye${pwShow.newPass ? "-slash" : ""}`} aria-hidden="true"></i>
                  </button>
                </div>

                {pwForm.newPass && (
                  <div className="pf-pw-meter">
                    <div className="pf-pw-bars" aria-hidden="true">
                      {[0, 1, 2, 3].map((i) => (
                        <span
                          key={i}
                          className={`pf-pw-bar ${
                            i < pwScore ? pwBarClasses[pwScore - 1] : ""
                          }`}
                        />
                      ))}
                    </div>
                    <div className="pf-pw-strength-label">
                      পাসওয়ার্ডের মান: <strong>{pwScore > 0 ? pwScoreLabels[pwScore - 1] : "খুব দুর্বল"}</strong>
                    </div>
                    <ul className="pf-pw-checks">
                      <li className={pwChecks.len8 ? "is-met" : ""}>
                        <i className={`fas fa-${pwChecks.len8 ? "check" : "circle"}`} aria-hidden="true"></i>
                        কমপক্ষে ৮ অক্ষর
                      </li>
                      <li className={pwChecks.number ? "is-met" : ""}>
                        <i className={`fas fa-${pwChecks.number ? "check" : "circle"}`} aria-hidden="true"></i>
                        অন্তত একটি সংখ্যা (0-9)
                      </li>
                      <li className={pwChecks.mixed ? "is-met" : ""}>
                        <i className={`fas fa-${pwChecks.mixed ? "check" : "circle"}`} aria-hidden="true"></i>
                        বড় ও ছোট হাতের অক্ষর (Aa)
                      </li>
                    </ul>
                  </div>
                )}
              </div>

              <div className="pf-field">
                <label className="pf-label" htmlFor="pf-pw-confirm">
                  নতুন পাসওয়ার্ড নিশ্চিত করুন
                </label>
                <div className="pf-pw-input-wrap">
                  <input
                    id="pf-pw-confirm"
                    type={pwShow.confirm ? "text" : "password"}
                    className="pf-input"
                    placeholder="পুনরায় নতুন পাসওয়ার্ড লিখুন"
                    value={pwForm.confirm}
                    onChange={(e) => setPwForm((f) => ({ ...f, confirm: e.target.value }))}
                    required
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    className="pf-pw-toggle"
                    onClick={() => setPwShow((s) => ({ ...s, confirm: !s.confirm }))}
                    aria-label={pwShow.confirm ? "পাসওয়ার্ড লুকান" : "পাসওয়ার্ড দেখুন"}
                  >
                    <i className={`fas fa-eye${pwShow.confirm ? "-slash" : ""}`} aria-hidden="true"></i>
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className="pf-btn is-primary pf-submit-btn"
                disabled={pwLoading}
              >
                {pwLoading ? (
                  <>
                    <span className="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
                    <span>আপডেট হচ্ছে...</span>
                  </>
                ) : (
                  <>
                    <i className="fas fa-key" aria-hidden="true"></i>
                    <span>পাসওয়ার্ড আপডেট করুন</span>
                  </>
                )}
              </button>
            </form>
          </section>
        </div>
      )}

      {/* QR Code / ID Modal */}
      <EmployeeQRModal
        show={showQRModal}
        onHide={() => setShowQRModal(false)}
        employee={user}
      />

      {/* Accessible React NID Lightbox Modal (Dark-Mode Safe) */}
      {showNidModal && nidUrl && (
        <div
          className="pf-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pf-nid-modal-title"
          onClick={() => setShowNidModal(false)}
        >
          <div className="pf-modal" onClick={(e) => e.stopPropagation()}>
            <div className="pf-modal-head">
              <h3 id="pf-nid-modal-title" className="pf-modal-title">
                <i className="fas fa-id-card" aria-hidden="true"></i>
                <span>এনআইডি ডকুমেন্ট প্রিভিউ — {user.full_name}</span>
              </h3>
              <div className="pf-modal-head-actions">
                <a
                  href={nidUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="pf-btn is-sm"
                >
                  <i className="fas fa-arrow-up-right-from-square" aria-hidden="true"></i>
                  <span>নতুন ট্যাবে খুলুন</span>
                </a>
                <button
                  type="button"
                  className="pf-modal-close"
                  onClick={() => setShowNidModal(false)}
                  aria-label="বন্ধ করুন"
                >
                  <i className="fas fa-xmark" aria-hidden="true"></i>
                </button>
              </div>
            </div>
            <div className="pf-modal-body">
              <img
                src={nidUrl}
                alt="এনআইডি ডকুমেন্ট পূর্ণ প্রিভিউ"
                className="pf-modal-img"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Profile;
