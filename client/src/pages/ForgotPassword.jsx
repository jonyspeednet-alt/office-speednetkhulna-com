import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import BrandLogo from "../components/BrandLogo";
import { t, getLocale, setLocale } from "../i18n";
import "../styles/Login.css";

const ShieldLockIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    <rect x="9" y="10" width="6" height="5" rx="1" />
    <path d="M10 10V8a2 2 0 1 1 4 0v2" />
  </svg>
);

const SunIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="4"></circle>
    <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path>
  </svg>
);

const MoonIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
  </svg>
);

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

const ForgotPassword = () => {
  const [locale, setCurrentLocale] = useState(() => getLocale());
  const [isDarkMode, setIsDarkMode] = useState(readInitialDarkMode);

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

  const handleLocaleChange = (nextLocale) => {
    setCurrentLocale(setLocale(nextLocale));
  };

  return (
    <div className="login-container" data-locale={locale}>
      <div className="login-card animate-fade-in-up">
        <div className="sl-card-top sl-fp-top">
          <div className="sl-fp-logo-wrap">
            <BrandLogo variant="mark" className="logo" alt="Speed Net Khulna" />
          </div>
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

        <div className="sl-fp-box">
          <div className="sl-fp-head">
            <span className="sl-fp-icon">
              <ShieldLockIcon />
            </span>
            <h1>{t("forgotPassword.title")}</h1>
          </div>
          <p className="sl-fp-muted">{t("forgotPassword.subtitle")}</p>
          <p className="sl-fp-body">
            {t("forgotPassword.contactAdminPrefix")}{" "}
            <strong>{t("forgotPassword.contactSysAdmin")}</strong>{" "}
            {t("forgotPassword.contactOr")}{" "}
            <strong>{t("forgotPassword.contactItDept")}</strong>{" "}
            {t("forgotPassword.contactAdminSuffix")}
          </p>
          <div className="sl-fp-dept">
            {t("forgotPassword.deptLabel")}
          </div>
        </div>

        <div className="sl-notice sl-notice-info sl-fp-tip">
          <div>
            <strong>{t("forgotPassword.tipTitle")}</strong>{" "}
            {t("forgotPassword.tipBodyPrefix")}{" "}
            <strong>{t("forgotPassword.tipProfile")}</strong>{" "}
            {t("forgotPassword.tipBodySuffix")}
          </div>
        </div>

        <Link to="/login" className="sl-submit sl-fp-back">
          <span aria-hidden="true">←</span>
          <span>{t("forgotPassword.backToLogin")}</span>
        </Link>

        <p className="sl-copy">© 2026 Speed Net Khulna</p>
      </div>
    </div>
  );
};

export default ForgotPassword;
