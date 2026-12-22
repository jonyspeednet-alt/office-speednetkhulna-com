import apiClient from "../config/axiosConfig";

const emitAuthChange = () => {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("auth-change"));
  }
};

const waitForPendingLogout = async () => {
  if (typeof window === "undefined") return;
  const deadline = Date.now() + 35_000;
  while (Date.now() < deadline) {
    const startedAt = Number(localStorage.getItem("logoutPending") || 0);
    if (!startedAt) return;
    // Recover a stale marker if the tab closed before logout could finish.
    if (Date.now() - startedAt > 35_000) {
      localStorage.removeItem("logoutPending");
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw { message: "Logout is still processing. Please try again." };
};

/**
 * Logs in the user.
 * @param {string} phone - Phone number or Email
 * @param {string} password
 */
export const isInIframe = () => {
  try {
    return typeof window !== "undefined" && window.self !== window.top;
  } catch {
    return true;
  }
};

export const loginUser = async (phone, password, options = {}) => {
  try {
    // Do not race a previous tab's server-side token invalidation.
    await waitForPendingLogout();
    // Ensure previous session data cannot leak into a new login flow.
    try { localStorage.removeItem("token"); } catch {}
    try {
      sessionStorage.removeItem("token");
      sessionStorage.removeItem("preview_iframe_token");
    } catch {}
    localStorage.removeItem("user");
    localStorage.removeItem("expiresAt");
    emitAuthChange();

    const response = await apiClient.post(
      "/api/auth/login",
      {
        identifier: phone,
        password,
        keepSignedIn: options.keepSignedIn === true,
      },
      { _skipAuthRedirect: true },
    );
    // Store basic user info in localStorage (for UI access) — token stays httpOnly cookie in top-level window
    if (response.data.user) {
      localStorage.setItem("user", JSON.stringify(response.data.user));
    }
    if (response.data.expiresAt) {
      localStorage.setItem("expiresAt", String(response.data.expiresAt));
    }
    if (isInIframe() && response.data.token) {
      try {
        sessionStorage.setItem("preview_iframe_token", response.data.token);
      } catch {}
    }
    // Legacy cleanup: do NOT store token in localStorage
    try { localStorage.removeItem("token"); } catch {}
    try { sessionStorage.removeItem("token"); } catch {}
    emitAuthChange();
    return response.data;
  } catch (error) {
    const status = error.response?.status;
    // 401 (invalid credentials) and 429 (rate limit) are expected client states shown in the form.
    if (status !== 401 && status !== 429) {
      console.error("Login API Error:", error);
    }
    const responseData = error.response?.data;
    const headers = error.response?.headers || {};
    // Surface rate-limit metadata so Login.jsx can show countdown + scope
    const retryAfter =
      Number(headers["retry-after"] || headers["ratelimit-reset"] || 0) || 0;
    const scope =
      (responseData && typeof responseData === "object" && responseData.scope) ||
      undefined;
    if (status === 502 || status === 503 || status === 504) {
      throw {
        message: "Server is starting up or temporarily unavailable. Please try again in a moment.",
        status,
        retryAfter,
        scope,
      };
    }
    if (typeof responseData === "string") {
      const isHtml = /<!doctype|<html/i.test(responseData);
      throw {
        message: isHtml ? (error.message || "Login failed") : responseData,
        status,
        retryAfter,
        scope,
      };
    }
    if (responseData && typeof responseData === "object") {
      throw { ...responseData, status, retryAfter };
    }
    throw { message: error.message || "Login failed", status, retryAfter };
  }
};

/**
 * Changes the user's own password.
 * @param {string} currentPassword
 * @param {string} newPassword
 */
export const changePassword = async (currentPassword, newPassword) => {
  try {
    const response = await apiClient.post("/api/auth/change-password", {
      current_password: currentPassword,
      new_password: newPassword,
    });
    if (response.data?.expiresAt) {
      localStorage.setItem("expiresAt", String(response.data.expiresAt));
    }
    if (isInIframe() && response.data?.token) {
      try {
        sessionStorage.setItem("preview_iframe_token", response.data.token);
      } catch {}
    }
    try {
      const rawUser = localStorage.getItem("user");
      if (rawUser) {
        const parsed = JSON.parse(rawUser);
        if (parsed && typeof parsed === "object") {
          parsed.must_change_password = false;
          localStorage.setItem("user", JSON.stringify(parsed));
        }
      }
    } catch {}
    emitAuthChange();
    return response.data;
  } catch (error) {
    const responseData = error.response?.data;
    if (responseData && typeof responseData === "object") throw responseData;
    throw { message: error.message || "Password change failed" };
  }
};

/**
 * Refreshes the current user's session token (httpOnly cookie refreshed server-side).
 */
export const refreshSession = async () => {
  const response = await apiClient.post("/api/auth/refresh");
  if (response.data?.expiresAt) {
    localStorage.setItem("expiresAt", String(response.data.expiresAt));
  }
  if (isInIframe() && response.data?.token) {
    try {
      sessionStorage.setItem("preview_iframe_token", response.data.token);
    } catch {}
  }
  // Do NOT store token in localStorage
  try { localStorage.removeItem("token"); } catch {}
  return response.data;
};

const clearLocalSessionState = () => {
  try { localStorage.removeItem("token"); } catch {}
  try {
    sessionStorage.removeItem("token");
    sessionStorage.removeItem("preview_iframe_token");
    sessionStorage.removeItem("notice_login_popup_pending");
  } catch {}
  localStorage.removeItem("user");
  localStorage.removeItem("expiresAt");
  emitAuthChange();
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("auth-logout"));
  }
};

const buildLogoutRequestConfig = () => {
  const config = { _skipAuthRedirect: true };
  if (isInIframe()) {
    try {
      const iframeToken = sessionStorage.getItem("preview_iframe_token");
      if (iframeToken) {
        config.headers = {
          "X-Preview-Iframe": "1",
          Authorization: `Bearer ${iframeToken}`,
        };
      }
    } catch {}
  }
  return config;
};

/**
 * Logs out the user.
 */
export const logoutUser = async () => {
  // Capture the active iframe Bearer token before clearing local state so the
  // server receives the current token rather than falling back to a stale cookie.
  const requestConfig = buildLogoutRequestConfig();
  // Shared marker prevents another tab from starting a new login while this
  // request is invalidating the user's token version.
  localStorage.setItem("logoutPending", String(Date.now()));
  clearLocalSessionState();

  try {
    await apiClient.post("/api/auth/logout", undefined, requestConfig);
  } catch (error) {
    // 401 means the session is already invalidated server-side.
    if (error?.response?.status !== 401) {
      console.error("Logout failed", error);
    }
  } finally {
    localStorage.removeItem("logoutPending");
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("auth-logout-complete"));
    }
  }
};

/**
 * Logs out the user from all active browsers/devices.
 */
export const logoutAllSessions = async () => {
  const requestConfig = buildLogoutRequestConfig();
  localStorage.setItem("logoutPending", String(Date.now()));
  clearLocalSessionState();

  try {
    await apiClient.post("/api/auth/logout-all", undefined, requestConfig);
  } catch (error) {
    if (error?.response?.status !== 401) {
      console.error("Logout all failed", error);
    }
  } finally {
    localStorage.removeItem("logoutPending");
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("auth-logout-complete"));
    }
  }
};
