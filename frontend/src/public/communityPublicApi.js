import { AccountApiError, accountApi } from "../account/accountApi.js";

const COLLECTIONS = Object.freeze({
  reviews: { target: "products", report: "reviews" },
  comments: { target: "showrooms", report: "comments" },
});

export function createPublicCommunityApi({
  baseUrl = (import.meta.env?.VITE_API_BASE_URL ?? "").replace(/\/+$/, ""),
  fetchImpl = globalThis.fetch?.bind(globalThis),
  authApi = accountApi,
} = {}) {
  let customer = undefined;

  async function getAvailability() {
    const capabilities = await authApi.loadCapabilities();
    if (!capabilities?.customerCommunityEnabled) return { available: false, customer: null };
    return { available: true, customer: await resolveCustomer() };
  }

  async function resolveCustomer() {
    if (customer !== undefined) return customer;
    try {
      customer = await authApi.fetchMe();
    } catch (error) {
      if (error?.status === 403) customer = null;
      else throw error;
    }
    return customer;
  }

  function setCustomer(nextCustomer) {
    customer = nextCustomer?.user?.accountType === "CUSTOMER" ? nextCustomer : null;
    return customer;
  }

  function descriptorFor(kind) {
    const descriptor = COLLECTIONS[kind];
    if (!descriptor) throw new TypeError("Unknown community collection");
    return descriptor;
  }

  async function request(path, options = {}) {
    if (!baseUrl) throw new AccountApiError("VITE_API_BASE_URL is not configured.");
    if (!fetchImpl) throw new AccountApiError("Fetch is not available.");
    const method = options.method ?? "GET";
    const headers = {};
    if (options.body) headers["Content-Type"] = "application/json";
    if (!new Set(["GET", "HEAD", "OPTIONS"]).has(method)) {
      const csrfToken = authApi.getCsrfToken?.();
      if (!csrfToken) throw new AccountApiError("Sign in again to continue.", { status: 401 });
      headers["X-CSRF-Token"] = csrfToken;
    }
    const response = await fetchImpl(`${baseUrl}/api${path}`, {
      method,
      headers,
      credentials: "include",
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    });
    const body = response.status === 204 ? null : await readJson(response);
    if (!response.ok) {
      throw new AccountApiError(body?.message ?? `Request failed with status ${response.status}`, {
        status: response.status,
        details: body?.details,
        requestId: body?.requestId,
      });
    }
    return body;
  }

  async function requireCustomer() {
    const current = await resolveCustomer();
    if (!current?.user || current.user.accountType !== "CUSTOMER") {
      throw new AccountApiError("Sign in as a Customer to continue.", { status: 401 });
    }
  }

  return {
    getAvailability,
    setCustomer,
    async list(kind, targetId, { limit = 12, cursor, signal } = {}) {
      const descriptor = descriptorFor(kind);
      const params = new URLSearchParams({ limit: String(limit) });
      if (cursor) params.set("cursor", cursor);
      return request(`/community/${descriptor.target}/${encodeURIComponent(targetId)}/${kind}?${params}`, { signal });
    },
    async create(kind, targetId, payload, options = {}) {
      await requireCustomer();
      const descriptor = descriptorFor(kind);
      return request(`/community/${descriptor.target}/${encodeURIComponent(targetId)}/${kind}`, { ...options, method: "POST", body: payload });
    },
    async report(kind, id, reason, options = {}) {
      await requireCustomer();
      const descriptor = descriptorFor(kind);
      return request(`/community/${descriptor.report}/${encodeURIComponent(id)}/reports`, { ...options, method: "POST", body: { reason } });
    },
  };
}

async function readJson(response) {
  try { return await response.json(); } catch { return null; }
}

export const publicCommunityApi = createPublicCommunityApi();
