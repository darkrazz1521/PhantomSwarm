export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

export const OPERATOR_KEY_STORAGE = "phantomswarm_operator_key";
export const POLL_INTERVAL_STORAGE = "phantomswarm_poll_interval";

export class ApiError extends Error {
  constructor(message, status, detail = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
    this.isAuthError = status === 401 || status === 403;
  }
}

export function getOperatorKey() {
  try {
    return localStorage.getItem(OPERATOR_KEY_STORAGE) || "";
  } catch {
    return "";
  }
}

export function setOperatorKey(key) {
  try {
    const trimmed = (key || "").trim();
    if (trimmed) {
      localStorage.setItem(OPERATOR_KEY_STORAGE, trimmed);
    } else {
      localStorage.removeItem(OPERATOR_KEY_STORAGE);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function clearOperatorKey() {
  try {
    localStorage.removeItem(OPERATOR_KEY_STORAGE);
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
  const method = (options.method || "GET").toUpperCase();
  const headers = new Headers(options.headers || {});
  headers.set("Accept", "application/json");

  if (options.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  if (method === "POST" || method === "PATCH") {
    const key = getOperatorKey();
    if (key) {
      headers.set("X-Cron-Secret", key);
    }
  }

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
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
    const msg =
      response.status === 401 || response.status === 403
        ? "Operator Key missing or invalid (401/403). Please set your X-Cron-Secret."
        : detail;
    throw new ApiError(msg, response.status, detail);
  }

  return payload;
}

export const api = {
  fetchHealth: () => request("/api/health"),
  fetchOverview: () => request("/api/overview"),
  triggerTick: () => request("/api/tick", { method: "POST" }),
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
};
