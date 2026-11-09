import React, { useState, useEffect } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { loginUser } from "../services/authService";
import BrandLogo from "../components/BrandLogo";
import { t, getLocale, setLocale } from "../i18n";
import "../styles/Login.css";

const UserIcon = (props) => (
    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
        <circle cx="12" cy="7" r="4"></circle>
    </svg>
);

const LockIcon = (props) => (
    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
        <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
        <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
    </svg>
);

const EyeIcon = (props) => (
    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
        <circle cx="12" cy="12" r="3"></circle>
    </svg>
);

const EyeOffIcon = (props) => (
    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path>
        <line x1="1" y1="1" x2="23" y2="23"></line>
    </svg>
);

const AlertCircleIcon = (props) => (
    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
        <circle cx="12" cy="12" r="10"></circle>
        <line x1="12" y1="8" x2="12" y2="12"></line>
        <line x1="12" y1="16" x2="12.01" y2="16"></line>
    </svg>
);

const Login = () => {
    const [phone, setPhone] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [capsLockOn, setCapsLockOn] = useState(false);
    const [rememberMe, setRememberMe] = useState(false);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);
    const [locale, setCurrentLocale] = useState(() => getLocale());
    // 429 lockout countdown — prevents hammering (which would extend the window)
    const [lockSeconds, setLockSeconds] = useState(0);
    const [lockScope, setLockScope] = useState(""); // 'account' | 'ip' | ''
    const navigate = useNavigate();
    const queryClient = useQueryClient();

    const ROLES = { ADMIN: "admin", SUPER_ADMIN: "super admin" };
    const PATHS = { ADMIN_DASHBOARD: "/admin-dashboard", DASHBOARD: "/dashboard" };

    useEffect(() => {
        const savedPhone = localStorage.getItem("rememberedPhone");
        if (savedPhone) {
            setPhone(savedPhone);
            setRememberMe(true);
        }
    }, []);

    // Countdown timer for 429 lockout
    const isLockActive = lockSeconds > 0;
    useEffect(() => {
        if (!isLockActive) return;
        const tId = setInterval(() => setLockSeconds((s) => (s > 0 ? s - 1 : 0)), 1000);
        return () => clearInterval(tId);
    }, [isLockActive]);

    const fmtLock = (s) => {
        const m = Math.floor(s / 60);
        const r = s % 60;
        return `${m}:${String(r).padStart(2, "0")}`;
    };

    const handleLocaleChange = (nextLocale) => {
        const updated = setLocale(nextLocale);
        setCurrentLocale(updated);
    };

    const handleKeyEvent = (e) => {
        if (typeof e.getModifierState === "function") {
            setCapsLockOn(e.getModifierState("CapsLock"));
        }
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (lockSeconds > 0) return; // still locked — don't extend the window
        setError("");
        setLockScope("");
        setLoading(true);

        try {
            const data = await loginUser(phone.trim(), password);
            const user = data.user;

            queryClient.clear();

            if (rememberMe) {
                localStorage.setItem("rememberedPhone", phone.trim());
            } else {
                localStorage.removeItem("rememberedPhone");
            }

            const perms = user?.permissions || {};
            const hasPower =
                user?.is_super_admin ||
                user?.all_access ||
                perms.all_access ||
                perms["system.all_access"] ||
                user?.["system.all_access"];
            const role = user?.role?.toLowerCase() ?? "";
            if (hasPower || role === ROLES.ADMIN || role === ROLES.SUPER_ADMIN) {
                navigate(PATHS.ADMIN_DASHBOARD);
            } else {
                navigate(PATHS.DASHBOARD);
            }
        } catch (err) {
            if (err?.status === 429) {
                const secs =
                    Number(err.retryAfter) > 0 ? Number(err.retryAfter) : 15 * 60;
                setLockSeconds(secs);
                setLockScope(err.scope || "");
                const who =
                    err.scope === "ip"
                        ? "Too many attempts from this network. Others on the same WiFi are also paused — please wait."
                        : "Too many attempts for this phone/email. Other users can still log in.";
                setError(`${err.message || t("login.invalidCreds")} ${who}`);
            } else {
                setError(err.message || t("login.invalidCreds"));
            }
        } finally {
            // Never keep plaintext password in component memory
            setPassword("");
            setLoading(false);
        }
    };

    const isBn = locale === "bn";

    return (
        <div className="login-page">
            <div className="login-shell animate-fade-in-up">
                {/* Left Column: Brand & Enterprise Identity */}
                <aside className="login-brand-panel" aria-label="Organization overview">
                    <div className="login-brand-top">
                        <div className="login-logo-surface">
                            <BrandLogo variant="mark" className="logo" alt="Speed Net Khulna" />
                        </div>
                        <div className="login-brand-kicker">
                            {isBn
                                ? "ডিভিশনাল ইন্টারনেট সার্ভিস প্রোভাইডার · খুলনা"
                                : "Divisional Internet Service Provider · Khulna"}
                        </div>
                        <h2 className="login-brand-headline">
                            {isBn
                                ? "স্পিড নেট খুলনা অফিস ম্যানেজমেন্ট সিস্টেম"
                                : "Speed Net Khulna Office Management Portal"}
                        </h2>
                        <p className="login-brand-subtext">
                            {isBn
                                ? "কর্মী ব্যবস্থাপনা, ছুটি অনুমোদন, রিসেলার বিলিং, পার্টনার পোর্টাল এবং টেকনিক্যাল সাপোর্ট অপারেশন একই প্ল্যাটফর্মে।"
                                : "Unified workspace for HR operations, leave workflows, reseller billing, partner onboarding, and technical support verification."}
                        </p>

                        <div className="login-module-list">
                            <div className="login-module-item">
                                <span className="login-module-title">
                                    {isBn ? "এইচআর ও ছুটি" : "HR & Leave Workflows"}
                                </span>
                                <span className="login-module-desc">
                                    {isBn ? "কর্মী প্রোফাইল, ছুটি ও এইচআর ডকুমেন্ট" : "Employee directory, leave approvals & letters"}
                                </span>
                            </div>
                            <div className="login-module-item">
                                <span className="login-module-title">
                                    {isBn ? "রিসেলার ও বিলিং" : "Reseller & Billing"}
                                </span>
                                <span className="login-module-desc">
                                    {isBn ? "ব্যান্ডউইথ রিকোয়েস্ট, ইনভয়েস ও অডিট লগ" : "Bandwidth requests, invoices & financial logs"}
                                </span>
                            </div>
                            <div className="login-module-item">
                                <span className="login-module-title">
                                    {isBn ? "টেকনিক্যাল সাপোর্ট" : "Support & QC"}
                                </span>
                                <span className="login-module-desc">
                                    {isBn ? "টিকিট, রাউটার ট্র্যাকিং ও ভেরিফিকেশন" : "Support tickets, router inventory & QC"}
                                </span>
                            </div>
                            <div className="login-module-item">
                                <span className="login-module-title">
                                    {isBn ? "প্রকিউরমেন্ট ও অ্যাসেট" : "Procurement & Assets"}
                                </span>
                                <span className="login-module-desc">
                                    {isBn ? "পারচেজ অর্ডার এবং অফিস ইনভেন্টরি" : "Purchase orders & device handover tracking"}
                                </span>
                            </div>
                        </div>
                    </div>

                    <div className="login-brand-footer">
                        <span>Speed Net Khulna</span>
                        <span aria-hidden="true">·</span>
                        <span>{isBn ? "অনুমোদিত কর্মীদের জন্য সংরক্ষিত" : "Authorized Personnel Only"}</span>
                    </div>
                </aside>

                {/* Right Column: Login Form */}
                <main className="login-form-panel">
                    <div className="login-topbar">
                        <div className="login-mobile-logo">
                            <BrandLogo variant="mark" className="logo" alt="Speed Net Khulna" />
                        </div>
                        <span className="login-portal-label">
                            {isBn ? "অফিস পোর্টাল সাইন-ইন" : "Staff & Admin Sign-In"}
                        </span>
                        <div className="login-lang-switch" role="group" aria-label="Language selector">
                            <button
                                type="button"
                                className={`login-lang-btn ${locale === "en" ? "active" : ""}`}
                                onClick={() => handleLocaleChange("en")}
                            >
                                EN
                            </button>
                            <button
                                type="button"
                                className={`login-lang-btn ${locale === "bn" ? "active" : ""}`}
                                onClick={() => handleLocaleChange("bn")}
                            >
                                বাংলা
                            </button>
                        </div>
                    </div>

                    <div className="login-form-header">
                        <h1>{t("login.welcomeBack")}</h1>
                        <p>{t("login.subtitle")}</p>
                    </div>

                    {error && (
                        <div className="login-alert" role="alert" aria-live="polite">
                            <AlertCircleIcon className="login-alert-icon" />
                            <div className="login-alert-content">
                                <div>{error}</div>
                                {lockSeconds > 0 && (
                                    <span className="login-lock-timer">
                                        {lockScope === "ip" ? "Network lock" : "Account lock"} · Retry in {fmtLock(lockSeconds)}
                                    </span>
                                )}
                            </div>
                        </div>
                    )}

                    <form onSubmit={handleSubmit} noValidate>
                        <div className="login-field-group">
                            <div className="login-label-row">
                                <label htmlFor="phone" className="form-label ui-required">
                                    {t("login.phoneLabel")}
                                </label>
                                <span className="login-field-hint">
                                    {isBn ? "01XXXXXXXXX / ইমেইল / ID" : "01XXXXXXXXX, Email or ID"}
                                </span>
                            </div>
                            <div className="input-wrapper">
                                <UserIcon className="input-icon" />
                                <input
                                    type="text"
                                    id="phone"
                                    name="identifier"
                                    autoComplete="username"
                                    className="form-control with-icon"
                                    placeholder={
                                        isBn
                                            ? "ফোন নম্বর, ইমেইল বা এমপ্লয়ি আইডি"
                                            : "01XXXXXXXXX, email or SNKHL-XXXX"
                                    }
                                    value={phone}
                                    onChange={(e) => {
                                        setPhone(e.target.value);
                                        if (error && lockSeconds === 0) setError("");
                                    }}
                                    disabled={loading}
                                    required
                                />
                            </div>
                        </div>

                        <div className="login-field-group">
                            <div className="login-label-row">
                                <label htmlFor="password" className="form-label ui-required">
                                    {t("login.passwordLabel")}
                                </label>
                            </div>
                            <div className="input-wrapper">
                                <LockIcon className="input-icon" />
                                <input
                                    type={showPassword ? "text" : "password"}
                                    id="password"
                                    name="password"
                                    autoComplete="current-password"
                                    className="form-control with-icon"
                                    placeholder={t("login.passwordPlaceholder")}
                                    value={password}
                                    onChange={(e) => {
                                        setPassword(e.target.value);
                                        if (error && lockSeconds === 0) setError("");
                                    }}
                                    onKeyUp={handleKeyEvent}
                                    onKeyDown={handleKeyEvent}
                                    disabled={loading}
                                    required
                                />
                                <button
                                    type="button"
                                    className="login-input-action"
                                    onClick={() => setShowPassword((prev) => !prev)}
                                    aria-label={showPassword ? "Hide password" : "Show password"}
                                    title={showPassword ? "Hide password" : "Show password"}
                                    tabIndex={0}
                                >
                                    {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                                </button>
                            </div>
                            {capsLockOn && (
                                <div className="login-capslock-warning" role="status">
                                    <span>Caps Lock চালু আছে (Caps Lock is ON)</span>
                                </div>
                            )}
                        </div>

                        <div className="login-options-row">
                            <div className="form-check">
                                <input
                                    className="form-check-input"
                                    type="checkbox"
                                    id="rememberMe"
                                    checked={rememberMe}
                                    onChange={(e) => setRememberMe(e.target.checked)}
                                />
                                <label className="form-check-label" htmlFor="rememberMe">
                                    {t("login.rememberMe")}
                                </label>
                            </div>
                            <Link to="/forgot-password" className="forgot-password-link">
                                {t("login.forgotPassword")}
                            </Link>
                        </div>

                        <button
                            type="submit"
                            className="login-submit-btn"
                            disabled={loading || lockSeconds > 0 || !phone.trim() || !password}
                        >
                            {loading && <span className="login-spinner" aria-hidden="true" />}
                            <span>
                                {loading
                                    ? t("login.loggingIn")
                                    : lockSeconds > 0
                                      ? `Try again in ${fmtLock(lockSeconds)}`
                                      : t("login.loginNow")}
                            </span>
                        </button>
                    </form>

                    <div className="login-footer-meta">
                        <span>&copy; 2026 Speed Net Khulna</span>
                        <span>{isBn ? "সাপোর্ট: আইটি ডিপার্টমেন্ট" : "Support: IT Department"}</span>
                    </div>
                </main>
            </div>
        </div>
    );
};

export default Login;
