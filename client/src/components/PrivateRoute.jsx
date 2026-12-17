import React, { useEffect, useState } from "react";
import { Navigate, useLocation, Outlet } from "react-router-dom";
import apiClient from "../config/axiosConfig";

/**
 * Private Route Wrapper — verify the HttpOnly cookie with the server before
 * rendering protected content. localStorage user data is only a UI cache,
 * never proof of an active session.
 */
const PrivateRoute = () => {
  const location = useLocation();
  const [status, setStatus] = useState("checking");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const handleCrossTabLogout = (event) => {
      if (event.key === "logoutPending" && event.newValue) {
        setStatus("logging-out");
      } else if (event.key === "logoutPending" && event.newValue === null) {
        setStatus("unauthenticated");
      } else if (event.key === "user" && event.newValue === null) {
        localStorage.removeItem("expiresAt");
        setStatus("unauthenticated");
      }
    };
    window.addEventListener("storage", handleCrossTabLogout);
    return () => window.removeEventListener("storage", handleCrossTabLogout);
  }, []);

  useEffect(() => {
    const handleLocalLogout = () => setStatus("logging-out");
    const handleLogoutComplete = () => setStatus("unauthenticated");
    window.addEventListener("auth-logout", handleLocalLogout);
    window.addEventListener("auth-logout-complete", handleLogoutComplete);
    return () => {
      window.removeEventListener("auth-logout", handleLocalLogout);
      window.removeEventListener("auth-logout-complete", handleLogoutComplete);
    };
  }, []);

  useEffect(() => {
    let active = true;
    let retryTimer = null;
    const MAX_STARTUP_RETRIES = 5;

    // Migration: clear legacy tokens if present (XSS mitigation).
    try {
      localStorage.removeItem("token");
      sessionStorage.removeItem("token");
    } catch {}

    const verifySession = (retryCount = 0) => {
      apiClient
        .get("/api/auth/me", { _skipAuthRedirect: true })
        .then(({ data }) => {
          if (!active) return;
          if (!data?.user) throw new Error("Session verification returned no user");
          localStorage.setItem("user", JSON.stringify(data.user));
          window.dispatchEvent(new Event("auth-change"));
          setStatus("authenticated");
        })
        .catch((error) => {
          if (!active) return;
          const code = Number(error?.response?.status || 0);
          if ([401, 403, 404].includes(code)) {
            localStorage.removeItem("user");
            localStorage.removeItem("expiresAt");
            try { sessionStorage.removeItem("preview_iframe_token"); } catch {}
            setStatus("unauthenticated");
            return;
          }
          // Transient server wake-up (502/503/504) or momentary network hiccup:
          // retry automatically before showing the unavailable state.
          const isTransient = code === 0 || code === 502 || code === 503 || code === 504;
          if (isTransient && retryCount < MAX_STARTUP_RETRIES) {
            const delayMs = Math.min(2500, 1000 + retryCount * 400);
            retryTimer = setTimeout(() => {
              if (active) verifySession(retryCount + 1);
            }, delayMs);
            return;
          }
          // A temporary network/API failure must not silently sign the user out.
          setStatus("unavailable");
        });
    };

    verifySession(0);

    return () => {
      active = false;
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [attempt]);

  if (status === "checking") {
    return (
      <div className="d-flex justify-content-center align-items-center vh-100" role="status" aria-live="polite">
        <div className="spinner-border text-primary">
          <span className="visually-hidden">Verifying session...</span>
        </div>
      </div>
    );
  }

  if (status === "logging-out") {
    return (
      <div className="d-flex justify-content-center align-items-center vh-100" role="status" aria-live="polite">
        <div className="spinner-border text-primary">
          <span className="visually-hidden">Signing out...</span>
        </div>
      </div>
    );
  }

  if (status === "unauthenticated") {
    const requestedPath = `${location.pathname || ""}${location.search || ""}`;
    const isSafeRedirect =
      requestedPath.startsWith("/") &&
      !requestedPath.startsWith("//") &&
      !requestedPath.includes("/login") &&
      !requestedPath.includes("/logout") &&
      requestedPath !== "/";
    const loginTarget = isSafeRedirect
      ? `/login?reason=auth&redirect=${encodeURIComponent(requestedPath)}`
      : "/login";
    return <Navigate to={loginTarget} state={{ from: location, reason: "auth" }} replace />;
  }

  if (status === "unavailable") {
    return (
      <div className="d-flex flex-column justify-content-center align-items-center vh-100 gap-3 px-3 text-center">
        <p className="text-muted mb-0">Could not verify your session. Check your connection and try again.</p>
        <div className="d-flex gap-2">
          <button type="button" className="btn btn-primary" onClick={() => {
            setStatus("checking");
            setAttempt((value) => value + 1);
          }}>
            Retry
          </button>
          <a href="/login" className="btn btn-outline-secondary">
            Go to Login
          </a>
        </div>
      </div>
    );
  }

  return <Outlet />;
};

export default PrivateRoute;
