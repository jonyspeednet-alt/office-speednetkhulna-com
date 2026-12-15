import React, { useState, useEffect, useCallback } from "react";
import { useNavigate, useLocation, Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import apiClient from "../config/axiosConfig";
import { loginUser, changePassword, logoutUser } from "../services/authService";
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

const AlertCircleIcon = (props) => (
    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
        <circle cx="12" cy="12" r="10"></circle>
        <line x1="12" y1="8" x2="12" y2="12"></line>
        <line x1="12" y1="16" x2="12.01" y2="16"></line>
    </svg>
);

const InfoCircleIcon = (props) => (
    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
        <circle cx="12" cy="12" r="10"></circle>
        <line x1="12" y1="16" x2="12" y2="12"></line>
        <line x1="12" y1="8" x2="12.01" y2="8"></line>
    </svg>
);

const SunIcon = (props) => (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
        <circle cx="12" cy="12" r="4"></circle>
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path>
    </svg>
);

const MoonIcon = (props) => (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
        <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
    </svg>
);

const LOCK_STORAGE_KEY = "sl_login_lock";

const readInitialDarkMode = () => {
    try {
        const stored = localStorage.getItem("darkMode");
        if (stored === "true") return true;
        if (stored === "false") return false;
        return typeof window !== "undefined" &&
            window.matchMedia &&
            window.matchMedia("(prefers-color-scheme: dark)").matches;
    } catch {
        return false;
    }
};

const readStoredLock = () => {
    try {
        const raw = localStorage.getItem(LOCK_STORAGE_KEY);
        if (!raw) return { seconds: 0, scope: "" };
        const parsed = JSON.parse(raw);
        const remaining = Math.ceil((Number(parsed?.until || 0) - Date.now()) / 1000);
        if (remaining > 0) {
            return { seconds: remaining, scope: String(parsed?.scope || "") };
        }
        localStorage.removeItem(LOCK_STORAGE_KEY);
    } catch {}
    return { seconds: 0, scope: "" };
};

const ROLES = { ADMIN: "admin", SUPER_ADMIN: "super admin" };
const PATHS = { ADMIN_DASHBOARD: "/admin-dashboard", DASHBOARD: "/dashboard" };

const Login = () => {
    const navigate = useNavigate();
    const location = useLocation();
    const queryClient = useQueryClient();

    const [phone, setPhone] = useState("");
    const [password, setPassword] = useState("");
    const [capsLockOn, setCapsLockOn] = useState(false);
    const [rememberMe, setRememberMe] = useState(false);
    const [keepSignedIn, setKeepSignedIn] = useState(false);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);
    const [checkingSession, setCheckingSession] = useState(true);
    const [locale, setCurrentLocale] = useState(() => getLocale());
    const [isDarkMode, setIsDarkMode] = useState(readInitialDarkMode);

    // 429 lockout countdown — persisted across reloads so users don't extend the window
    const initialLock = readStoredLock();
    const [lockSeconds, setLockSeconds] = useState(initialLock.seconds);
    const [lockScope, setLockScope] = useState(initialLock.scope);

    // Forced password change flow when account has must_change_password === true
    const [forceChangeUser, setForceChangeUser] = useState(null);
    const [forceNeedsCurrent, setForceNeedsCurrent] = useState(false);
    const [forceCurrentPw, setForceCurrentPw] = useState("");
    const [forceNewPw, setForceNewPw] = useState("");
    const [forceConfirmPw, setForceConfirmPw] = useState("");
    const [forceError, setForceError] = useState("");
    const [forceLoading, setForceLoading] = useState(false);

    const resolveRedirectTarget = useCallback((user) => {
        const params = new URLSearchParams(location.search);
        const queryRedirect = params.get("redirect");
        if (queryRedirect && queryRedirect.startsWith("/") && !queryRedirect.startsWith("//") && !queryRedirect.includes("/login")) {
            return queryRedirect;
        }
        const from = location.state?.from;
        if (from && typeof from.pathname === "string" && from.pathname.startsWith("/") && !from.pathname.startsWith("//") && !from.pathname.includes("/login")) {
            return `${from.pathname}${from.search || ""}`;
        }
        const perms = user?.permissions || {};
        const hasPower =
            user?.is_super_admin ||
            user?.all_access ||
            perms.all_access ||
            perms["system.all_access"] ||
            user?.["system.all_access"];
        const role = user?.role?.toLowerCase() ?? "";
        return (hasPower || role === ROLES.ADMIN || role === ROLES.SUPER_ADMIN)
            ? PATHS.ADMIN_DASHBOARD
            : PATHS.DASHBOARD;
    }, [location.search, location.state]);

    // Sync body [data-theme] attribute, scroll lock, and cross-tab theme updates
    useEffect(() => {
        document.body.classList.add("sl-auth-body");
        return () => document.body.classList.remove("sl-auth-body");
    }, []);

    useEffect(() => {
        document.body.setAttribute("data-theme", isDarkMode ? "dark" : "light");
        try {
            localStorage.setItem("darkMode", String(isDarkMode));
        } catch {}
        window.dispatchEvent(new CustomEvent("theme-change", { detail: isDarkMode ? "dark" : "light" }));
    }, [isDarkMode]);

    useEffect(() => {
        const handleStorage = (e) => {
            if (e?.key === "darkMode") {
                setIsDarkMode(e.newValue === "true");
            }
        };
        window.addEventListener("storage", handleStorage);
        return () => window.removeEventListener("storage", handleStorage);
    }, []);

    // Load remembered identifier
    useEffect(() => {
        try {
            const savedPhone = localStorage.getItem("rememberedPhone");
            if (savedPhone) {
                setPhone(savedPhone);
                setRememberMe(true);
            }
        } catch {}
    }, []);

    // Redirect immediately if user already holds a valid active session
    useEffect(() => {
        let active = true;
        const params = new URLSearchParams(location.search);
        if (params.get("reason") === "logged_out") {
            setCheckingSession(false);
            return () => { active = false; };
        }

        apiClient
            .get("/api/auth/me", { _skipAuthRedirect: true })
            .then(({ data }) => {
                if (!active) return;
                const activeUser = data?.user;
                if (!activeUser) {
                    setCheckingSession(false);
                    return;
                }
                if (activeUser.must_change_password === true) {
                    setForceChangeUser(activeUser);
                    setForceNeedsCurrent(true);
                    setCheckingSession(false);
                    return;
                }
                navigate(resolveRedirectTarget(activeUser), { replace: true });
            })
            .catch(() => {
                if (active) setCheckingSession(false);
            });

        return () => {
            active = false;
        };
    }, [location.search, navigate, resolveRedirectTarget]);

    // Countdown timer for 429 lockout
    const isLockActive = lockSeconds > 0;
    useEffect(() => {
        if (!isLockActive) {
            try { localStorage.removeItem(LOCK_STORAGE_KEY); } catch {}
            return;
        }
        const tId = setInterval(() => {
            setLockSeconds((s) => {
                if (s <= 1) {
                    try { localStorage.removeItem(LOCK_STORAGE_KEY); } catch {}
                    return 0;
                }
                return s - 1;
            });
        }, 1000);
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

    const resolveLocalizedAuthError = (err) => {
        const code = err?.code;
        if (code === "INVALID_CREDENTIALS") return t("login.invalidCreds");
        if (code === "VALIDATION_ERROR") return t("login.errValidation");
        if (code === "SERVER_ERROR" || code === "SERVER_CONFIG_ERROR") return t("login.errServer");
        if (!err?.status && err?.message && /network|timeout/i.test(err.message)) {
            return t("login.errNetwork");
        }
        return err?.message || t("login.invalidCreds");
    };

    const reasonParam = new URLSearchParams(location.search).get("reason") || (location.state?.reason || "");
    const reasonBanner =
        reasonParam === "expired"
            ? { tone: "warn", text: t("login.reasonExpired") }
            : reasonParam === "logged_out"
              ? { tone: "success", text: t("login.reasonLoggedOut") }
              : reasonParam === "auth"
                ? { tone: "info", text: t("login.reasonAuth") }
                : null;

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (lockSeconds > 0) return;
        setError("");
        setLockScope("");
        setLoading(true);

        const submittedPassword = password;
        try {
            const data = await loginUser(phone.trim(), submittedPassword, { keepSignedIn });
            const user = data.user;

            queryClient.clear();
            try { localStorage.removeItem(LOCK_STORAGE_KEY); } catch {}

            if (rememberMe) {
                localStorage.setItem("rememberedPhone", phone.trim());
            } else {
                localStorage.removeItem("rememberedPhone");
            }

            if (user?.must_change_password === true) {
                setForceChangeUser(user);
                setForceCurrentPw(submittedPassword);
                setForceNeedsCurrent(false);
                setPassword("");
                return;
            }

            navigate(resolveRedirectTarget(user), { replace: true });
        } catch (err) {
            if (err?.status === 429) {
                const secs = Number(err.retryAfter) > 0 ? Number(err.retryAfter) : 15 * 60;
                const scope = err.scope || "account";
                setLockSeconds(secs);
                setLockScope(scope);
                try {
                    localStorage.setItem(
                        LOCK_STORAGE_KEY,
                        JSON.stringify({ until: Date.now() + secs * 1000, scope }),
                    );
                } catch {}
                const who = scope === "ip" ? t("login.tooManyIp") : t("login.tooManyAccount");
                setError(`${t("login.invalidCreds")} ${who}`);
            } else {
                setError(resolveLocalizedAuthError(err));
            }
        } finally {
            setPassword("");
            setLoading(false);
        }
    };

    const handleForcePasswordSubmit = async (e) => {
        e.preventDefault();
        setForceError("");

        if (!forceCurrentPw) {
            setForceError(t("login.errValidation"));
            return;
        }
        if (forceNewPw.length < 8) {
            setForceError(t("login.forcePwMinLength"));
            return;
        }
        if (forceNewPw === forceCurrentPw) {
            setForceError(t("login.forcePwSame"));
            return;
        }
        if (forceNewPw !== forceConfirmPw) {
            setForceError(t("login.forcePwMismatch"));
            return;
        }

        setForceLoading(true);
        try {
            await changePassword(forceCurrentPw, forceNewPw);
            const targetUser = { ...(forceChangeUser || {}), must_change_password: false };
            setForceCurrentPw("");
            setForceNewPw("");
            setForceConfirmPw("");
            navigate(resolveRedirectTarget(targetUser), { replace: true });
        } catch (err) {
            const code = err?.code;
            if (code === "PASSWORD_TOO_SHORT") setForceError(t("login.forcePwMinLength"));
            else if (code === "PASSWORD_SAME") setForceError(t("login.forcePwSame"));
            else setForceError(err?.message || t("login.errServer"));
        } finally {
            setForceLoading(false);
        }
    };

    const handleSwitchAccount = async () => {
        setForceLoading(true);
        try {
            await logoutUser();
            queryClient.clear();
        } finally {
            setForceChangeUser(null);
            setForceCurrentPw("");
            setForceNewPw("");
            setForceConfirmPw("");
            setForceError("");
            setForceLoading(false);
        }
    };

    return (
        <div className="sl-page" data-locale={locale}>
            <main className="sl-layout">
                <section className="sl-brand-panel" aria-label="Speed Net Khulna staff portal">
                    <div className="sl-brand-glow sl-brand-glow-one" aria-hidden="true" />
                    <div className="sl-brand-glow sl-brand-glow-two" aria-hidden="true" />
                    <div className="sl-brand-top">
                        <div className="sl-brand-logo-surface">
                            <BrandLogo variant="mark" className="logo" alt="Speed Net Khulna" />
                        </div>
                        <span className="sl-brand-kicker">{t("login.portalKicker")}</span>
                        <h2 className="sl-brand-headline">{t("login.brandHeadline")}</h2>
                        <p className="sl-brand-description">{t("login.brandDescription")}</p>
                    </div>

                    <div className="sl-brand-highlights">
                        <div className="sl-highlight">
                            <span className="sl-highlight-icon" aria-hidden="true">
                                <svg viewBox="0 0 24 24"><path d="M12 3 19 6v5c0 5-3.5 8.2-7 10-3.5-1.8-7-5-7-10V6l7-3Z" /><path d="m9 12 2 2 4-4" /></svg>
                            </span>
                            <span>
                                <strong>{t("login.highlightSecurityTitle")}</strong>
                                <small>{t("login.highlightSecurityDesc")}</small>
                            </span>
                        </div>
                        <div className="sl-highlight">
                            <span className="sl-highlight-icon" aria-hidden="true">
                                <svg viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M20 8v6m3-3h-6" /></svg>
                            </span>
                            <span>
                                <strong>{t("login.highlightConnectedTitle")}</strong>
                                <small>{t("login.highlightConnectedDesc")}</small>
                            </span>
                        </div>
                        <div className="sl-highlight">
                            <span className="sl-highlight-icon" aria-hidden="true">
                                <svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M7 9h10M7 13h6M7 17h3" /></svg>
                            </span>
                            <span>
                                <strong>{t("login.highlightWorkflowTitle")}</strong>
                                <small>{t("login.highlightWorkflowDesc")}</small>
                            </span>
                        </div>
                    </div>
                    <div className="sl-brand-footer">
                        <span>{t("login.footerBrand")}</span>
                        <span>{t("login.footerTagline")}</span>
                    </div>
                </section>

                <section className="sl-card" aria-labelledby="staff-login-title">
                    <div className="sl-card-content">
                        <div className="sl-card-top">
                            <span className="sl-portal-label">
                                {forceChangeUser ? t("login.forcePwBadge") : t("login.staffAccessBadge")}
                            </span>
                            <div className="sl-top-actions">
                                <button
                                    type="button"
                                    className="sl-theme-btn"
                                    onClick={() => setIsDarkMode((prev) => !prev)}
                                    aria-label={isDarkMode ? t("login.themeLight") : t("login.themeDark")}
                                    title={isDarkMode ? t("login.themeLight") : t("login.themeDark")}
                                    aria-pressed={isDarkMode}
                                >
                                    {isDarkMode ? <SunIcon /> : <MoonIcon />}
                                </button>
                                <div className="login-lang-switch" role="group" aria-label="Language selector">
                                    <button
                                        type="button"
                                        className={`login-lang-btn ${locale === "en" ? "active" : ""}`}
                                        onClick={() => handleLocaleChange("en")}
                                        aria-pressed={locale === "en"}
                                    >EN</button>
                                    <button
                                        type="button"
                                        className={`login-lang-btn ${locale === "bn" ? "active" : ""}`}
                                        onClick={() => handleLocaleChange("bn")}
                                        aria-pressed={locale === "bn"}
                                    >বাংলা</button>
                                </div>
                            </div>
                        </div>

                        {checkingSession ? (
                            <div className="sl-session-check" role="status" aria-live="polite">
                                <span className="sl-spinner sl-spinner-dark" aria-hidden="true" />
                                <span>{t("login.checkingSession")}</span>
                            </div>
                        ) : (
                            <>
                                <div className="sl-mobile-brand">
                                    <div className="sl-mobile-logo-surface">
                                        <BrandLogo variant="mark" className="sl-mobile-logo-img" alt="Speed Net Khulna" />
                                    </div>
                                </div>
                                {forceChangeUser ? (
                            <div className="sl-force-pw">
                                <div className="sl-welcome-mark sl-welcome-mark-warn" aria-hidden="true">
                                    <LockIcon width="24" height="24" />
                                </div>
                                <h1 className="sl-title" id="staff-login-title">{t("login.forcePwTitle")}</h1>
                                <p className="sl-subtitle">
                                    {forceChangeUser.full_name ? `${forceChangeUser.full_name} — ` : ""}
                                    {t("login.forcePwSubtitle")}
                                </p>

                                {forceError && (
                                    <div className="sl-alert" role="alert" aria-live="polite">
                                        <AlertCircleIcon className="sl-alert-icon" />
                                        <div>{forceError}</div>
                                    </div>
                                )}

                                <form onSubmit={handleForcePasswordSubmit} noValidate>
                                    {forceNeedsCurrent && (
                                        <div className="sl-field">
                                            <label htmlFor="forceCurrentPw" className="sl-label">{t("login.forcePwCurrentLabel")}</label>
                                            <div className="sl-input-wrap">
                                                <LockIcon className="sl-input-icon" />
                                                <input
                                                    type="password"
                                                    id="forceCurrentPw"
                                                    autoComplete="current-password"
                                                    className="sl-input"
                                                    placeholder={t("login.forcePwCurrentPlaceholder")}
                                                    value={forceCurrentPw}
                                                    onChange={(e) => {
                                                        setForceCurrentPw(e.target.value);
                                                        if (forceError) setForceError("");
                                                    }}
                                                    disabled={forceLoading}
                                                    required
                                                />
                                            </div>
                                        </div>
                                    )}

                                    <div className="sl-field">
                                        <label htmlFor="forceNewPw" className="sl-label">{t("login.forcePwNewLabel")}</label>
                                        <div className="sl-input-wrap">
                                            <LockIcon className="sl-input-icon" />
                                            <input
                                                type="password"
                                                id="forceNewPw"
                                                autoComplete="new-password"
                                                enterKeyHint="next"
                                                className="sl-input"
                                                placeholder={t("login.forcePwNewPlaceholder")}
                                                value={forceNewPw}
                                                onChange={(e) => {
                                                    setForceNewPw(e.target.value);
                                                    if (forceError) setForceError("");
                                                }}
                                                disabled={forceLoading}
                                                minLength={8}
                                                required
                                            />
                                        </div>
                                    </div>

                                    <div className="sl-field">
                                        <label htmlFor="forceConfirmPw" className="sl-label">{t("login.forcePwConfirmLabel")}</label>
                                        <div className="sl-input-wrap">
                                            <LockIcon className="sl-input-icon" />
                                            <input
                                                type="password"
                                                id="forceConfirmPw"
                                                autoComplete="new-password"
                                                enterKeyHint="done"
                                                className="sl-input"
                                                placeholder={t("login.forcePwConfirmPlaceholder")}
                                                value={forceConfirmPw}
                                                onChange={(e) => {
                                                    setForceConfirmPw(e.target.value);
                                                    if (forceError) setForceError("");
                                                }}
                                                disabled={forceLoading}
                                                minLength={8}
                                                required
                                            />
                                        </div>
                                    </div>

                                    <button
                                        type="submit"
                                        className="sl-submit"
                                        disabled={forceLoading || !forceCurrentPw || !forceNewPw || !forceConfirmPw}
                                    >
                                        {forceLoading && <span className="sl-spinner" aria-hidden="true" />}
                                        <span>{forceLoading ? t("login.forcePwSubmitting") : t("login.forcePwSubmit")}</span>
                                    </button>
                                </form>

                                <div className="sl-force-actions">
                                    <button
                                        type="button"
                                        className="sl-link-btn"
                                        onClick={handleSwitchAccount}
                                        disabled={forceLoading}
                                    >
                                        {t("login.forcePwSignOut")}
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <>
                                <div className="sl-welcome-mark" aria-hidden="true">
                                    <svg viewBox="0 0 24 24"><path d="M12 3 20 7v5c0 4.5-3.2 7.6-8 9-4.8-1.4-8-4.5-8-9V7l8-4Z" /><path d="m9 12 2 2 4-4" /></svg>
                                </div>
                                <h1 className="sl-title" id="staff-login-title">{t("login.welcomeBack")}</h1>
                                <p className="sl-subtitle">{t("login.subtitle")}</p>

                                {reasonBanner && !error && (
                                    <div className={`sl-notice sl-notice-${reasonBanner.tone}`} role="status" aria-live="polite">
                                        <InfoCircleIcon className="sl-notice-icon" />
                                        <div>{reasonBanner.text}</div>
                                    </div>
                                )}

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
                                        <label htmlFor="phone" className="sl-label">{t("login.phoneLabel")}</label>
                                        <div className="sl-input-wrap">
                                            <UserIcon className="sl-input-icon" />
                                            <input
                                                type="text"
                                                id="phone"
                                                name="identifier"
                                                autoComplete="username"
                                                autoCapitalize="none"
                                                autoCorrect="off"
                                                spellCheck={false}
                                                enterKeyHint="next"
                                                className="sl-input"
                                                placeholder={t("login.phonePlaceholder")}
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
                                        <label htmlFor="password" className="sl-label">{t("login.passwordLabel")}</label>
                                        <div className="sl-input-wrap">
                                            <LockIcon className="sl-input-icon" />
                                            <input
                                                type="password"
                                                id="password"
                                                name="password"
                                                autoComplete="current-password"
                                                enterKeyHint="done"
                                                className="sl-input"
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
                                        </div>
                                        {capsLockOn && <div className="sl-caps" role="status">{t("login.capsLockOn")}</div>}
                                    </div>

                                    <div className="sl-options">
                                        <div className="sl-login-preferences">
                                            <label className="sl-remember" htmlFor="rememberMe">
                                                <input
                                                    type="checkbox"
                                                    id="rememberMe"
                                                    checked={rememberMe}
                                                    onChange={(e) => setRememberMe(e.target.checked)}
                                                />
                                                <span>{t("login.rememberLoginId")}</span>
                                            </label>
                                            <label className="sl-remember" htmlFor="keepSignedIn">
                                                <input
                                                    type="checkbox"
                                                    id="keepSignedIn"
                                                    checked={keepSignedIn}
                                                    onChange={(e) => setKeepSignedIn(e.target.checked)}
                                                />
                                                <span>{t("login.keepSignedIn")}</span>
                                            </label>
                                        </div>
                                        <Link to="/forgot-password" className="sl-link">{t("login.forgotPassword")}</Link>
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
                                        {!loading && lockSeconds === 0 && <span className="sl-submit-arrow" aria-hidden="true">→</span>}
                                    </button>
                                </form>

                                    <div className="sl-card-footer">
                                        <span className="sl-footer-lock" aria-hidden="true">⌑</span>
                                        <p>{t("login.authorizedSupportFooter")}</p>
                                    </div>
                                </>
                            )}
                        </>
                        )}
                    </div>
                </section>
            </main>
            <p className="sl-copy">© 2026 Speed Net Khulna</p>
        </div>
    );
};

export default Login;
