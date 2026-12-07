export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

export const TOKEN_STORAGE = "phantomswarm_token";
export const USERNAME_STORAGE = "phantomswarm_username";
export const POLL_INTERVAL_STORAGE = "phantomswarm_poll_interval";

let unauthorizedCallback = null;

export function setUnauthorizedHandler(handler) {
  unauthorizedCallback = typeof handler === "function" ? handler : null;
}

export class ApiError extends Error {
  constructor(message, status, detail = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
    this.isAuthError = status === 401 || status === 403;
  }
}

export function getAuthToken() {
  try {
    return localStorage.getItem(TOKEN_STORAGE) || "";
  } catch {
    return "";
  }
}

export function getStoredUsername() {
  try {
    return localStorage.getItem(USERNAME_STORAGE) || "admin";
  } catch {
    return "admin";
  }
}

export function setAuthToken(token, username = "admin") {
  try {
    const cleaned = (token || "").trim();
    if (cleaned) {
      localStorage.setItem(TOKEN_STORAGE, cleaned);
      localStorage.setItem(USERNAME_STORAGE, (username || "admin").trim() || "admin");
    } else {
      localStorage.removeItem(TOKEN_STORAGE);
      localStorage.removeItem(USERNAME_STORAGE);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function clearAuthToken() {
  try {
    localStorage.removeItem(TOKEN_STORAGE);
    localStorage.removeItem(USERNAME_STORAGE);
  } catch {
    // Ignore storage errors
  }
}

export function getStoredPollInterval() {
  try {
    const raw = Number(localStorage.getItem(POLL_INTERVAL_STORAGE) || "0");
    return [0, 30000, 60000].includes(raw) ? raw : 0;
  } catch {
    return 0;
  }
}

export function setStoredPollInterval(ms) {
  try {
    localStorage.setItem(POLL_INTERVAL_STORAGE, String(ms));
  } catch {
    // Ignore storage errors
  }
}

async function request(path, options = {}) {
  const { skipAuth = false, ...fetchOptions } = options;
  const method = (fetchOptions.method || "GET").toUpperCase();
  const headers = new Headers(fetchOptions.headers || {});
  headers.set("Accept", "application/json");

  if (fetchOptions.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  if (!skipAuth) {
    const token = getAuthToken();
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
  }

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...fetchOptions,
      method,
      headers,
    });
  } catch (networkErr) {
    throw new ApiError(
      `Network error reaching ${API_BASE_URL}: ${networkErr.message || "connection failed"}`,
      0,
    );
  }

  let payload = null;
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const detail = payload?.detail || payload?.message || response.statusText || "Request failed";
    if (response.status === 401 && !skipAuth) {
      clearAuthToken();
      if (unauthorizedCallback) {
        unauthorizedCallback(detail);
      }
    }
    throw new ApiError(detail, response.status, detail);
  }

  return payload;
}

export const api = {
  login: (username, password) =>
    request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
      skipAuth: true,
    }),
  fetchHealth: () => request("/api/health", { skipAuth: true }),
  fetchOverview: () => request("/api/overview"),
  triggerTick: () => request("/api/tick", { method: "POST" }),
  startTick: () => request("/api/tick/start", { method: "POST" }),
  fetchLiveTickState: () => request("/api/tick/live"),
  fetchAgents: () => request("/api/agents"),
  toggleAgent: (agentName, enabled) =>
    request(`/api/agents/${encodeURIComponent(agentName)}`, {
      method: "PATCH",
      body: JSON.stringify({ enabled }),
    }),
  fetchAssets: (page = 1, limit = 50) =>
    request(`/api/assets?page=${page}&limit=${limit}`),
  fetchFindings: (status = null, page = 1, limit = 50) => {
    const query = status && status !== "all" ? `&status=${encodeURIComponent(status)}` : "";
    return request(`/api/findings?page=${page}&limit=${limit}${query}`);
  },
  updateFindingStatus: (findingId, status) =>
    request(`/api/findings/${encodeURIComponent(findingId)}`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }),
  fetchReports: (status = null, page = 1, limit = 50) => {
    const query = status && status !== "all" ? `&status=${encodeURIComponent(status)}` : "";
    return request(`/api/reports?page=${page}&limit=${limit}${query}`);
  },
  fetchReportDetail: (reportId) =>
    request(`/api/reports/${encodeURIComponent(reportId)}`),
  updateReportStatus: (reportId, status) =>
    request(`/api/reports/${encodeURIComponent(reportId)}`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }),
  fetchPrograms: (page = 1, limit = 50) =>
    request(`/api/programs?page=${page}&limit=${limit}`),
  fetchHuntingPreferences: () => request("/api/hunting-preferences"),
  updateHuntingPreferences: (payload) =>
    request("/api/hunting-preferences", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
};
