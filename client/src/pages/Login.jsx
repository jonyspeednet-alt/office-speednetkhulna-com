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
                        ? t("login.tooManyIp")
                        : t("login.tooManyAccount");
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

    return (
        <div className="sl-page">
            <div className="sl-topbar">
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

            <main className="sl-card">
                <div className="sl-logo">
                    <BrandLogo variant="mark" className="logo" alt="Speed Net Khulna" />
                </div>

                <h1 className="sl-title">{t("login.welcomeBack")}</h1>
                <p className="sl-subtitle">{t("login.subtitle")}</p>

                {error && (
                    <div className="sl-alert" role="alert" aria-live="polite">
                        <AlertCircleIcon className="sl-alert-icon" />
                        <div>
                            <div>{error}</div>
                            {lockSeconds > 0 && (
                                <div className="sl-lock">
                                    {lockScope === "ip" ? t("login.networkLock") : t("login.accountLock")} · {t("login.retryIn", { time: fmtLock(lockSeconds) })}
                                </div>
                            )}
                        </div>
                    </div>
                )}

                <form onSubmit={handleSubmit} noValidate>
                    <div className="sl-field">
                        <label htmlFor="phone" className="sl-label">
                            {t("login.phoneLabel")}
                        </label>
                        <div className="sl-input-wrap">
                            <UserIcon className="sl-input-icon" />
                            <input
                                type="text"
                                id="phone"
                                name="identifier"
                                autoComplete="username"
                                className="sl-input"
                                placeholder={locale === "bn" ? "ফোন নম্বর, ইমেইল বা আইডি" : "Phone, email or ID"}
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

                    <div className="sl-field">
                        <label htmlFor="password" className="sl-label">
                            {t("login.passwordLabel")}
                        </label>
                        <div className="sl-input-wrap">
                            <LockIcon className="sl-input-icon" />
                            <input
                                type={showPassword ? "text" : "password"}
                                id="password"
                                name="password"
                                autoComplete="current-password"
                                className="sl-input sl-input-pw"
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
                                className="sl-toggle"
                                onClick={() => setShowPassword((prev) => !prev)}
                                aria-label={showPassword ? t("login.hidePassword") : t("login.showPassword")}
                                title={showPassword ? t("login.hidePassword") : t("login.showPassword")}
                            >
                                {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                            </button>
                        </div>
                        {capsLockOn && (
                            <div className="sl-caps" role="status">
                                {t("login.capsLockOn")}
                            </div>
                        )}
                    </div>

                    <div className="sl-options">
                        <label className="sl-remember" htmlFor="rememberMe">
                            <input
                                type="checkbox"
                                id="rememberMe"
                                checked={rememberMe}
                                onChange={(e) => setRememberMe(e.target.checked)}
                            />
                            <span>{t("login.rememberMe")}</span>
                        </label>
                        <Link to="/forgot-password" className="sl-link">
                            {t("login.forgotPassword")}
                        </Link>
                    </div>

                    <button
                        type="submit"
                        className="sl-submit"
                        disabled={loading || lockSeconds > 0 || !phone.trim() || !password}
                    >
                        {loading && <span className="sl-spinner" aria-hidden="true" />}
                        <span>
                            {loading
                                ? t("login.loggingIn")
                                : lockSeconds > 0
                                  ? t("login.tryAgainIn", { time: fmtLock(lockSeconds) })
                                  : t("login.loginNow")}
                        </span>
                    </button>
                </form>

                <p className="sl-footer">
                    {locale === "bn"
                        ? "শুধুমাত্র অনুমোদিত কর্মীদের জন্য · সাপোর্ট: আইটি ডিপার্টমেন্ট"
                        : "Authorized personnel only · Support: IT Department"}
                </p>
            </main>

            <p className="sl-copy">&copy; 2026 Speed Net Khulna</p>
        </div>
    );
};

export default Login;
