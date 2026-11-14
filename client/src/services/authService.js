import apiClient from "../config/axiosConfig";

const emitAuthChange = () => {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("auth-change"));
  }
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
    // Ensure previous session data cannot leak into a new login flow.
    try { localStorage.removeItem("token"); } catch {}
    try {
      sessionStorage.removeItem("token");
      sessionStorage.removeItem("preview_iframe_token");
    } catch {}
    localStorage.removeItem("user");
    localStorage.removeItem("expiresAt");
    emitAuthChange();

    const response = await apiClient.post("/api/auth/login", {
      identifier: phone,
      password,
      keepSignedIn: options.keepSignedIn === true,
    });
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
    console.error("Login API Error:", error);
    const status = error.response?.status;
    const responseData = error.response?.data;
    const headers = error.response?.headers || {};
    // Surface rate-limit metadata so Login.jsx can show countdown + scope
    const retryAfter =
      Number(headers["retry-after"] || headers["ratelimit-reset"] || 0) || 0;
    const scope =
      (responseData && typeof responseData === "object" && responseData.scope) ||
      undefined;
    if (typeof responseData === "string") {
      throw { message: responseData, status, retryAfter, scope };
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

/**
 * Logs out the user.
 */
export const logoutUser = async () => {
  // Start server invalidation, but clear the local session immediately so
  // protected UI/cache is not left active while the network request is pending.
  const serverLogout = apiClient.post("/api/auth/logout").catch((error) => {
    console.error("Logout failed", error);
  });

  try { localStorage.removeItem("token"); } catch {}
  try {
    sessionStorage.removeItem("token");
    sessionStorage.removeItem("preview_iframe_token");
  } catch {}
  localStorage.removeItem("user");
  localStorage.removeItem("expiresAt");
  emitAuthChange();
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("auth-logout"));
  }

  // Do not allow a new login to race a still-running server invalidation.
  // apiClient's own request timeout bounds this wait; navigation happens only
  // after the server has completed or the request has definitively failed.
  await serverLogout;
};
