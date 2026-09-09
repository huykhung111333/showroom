import { AccountApiError, accountApi } from "./accountApi.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function createAccountLibraryApi({
  baseUrl = (import.meta.env?.VITE_API_BASE_URL ?? "").replace(/\/+$/, ""),
  fetchImpl = globalThis.fetch?.bind(globalThis),
  authApi = accountApi,
} = {}) {
  async function request(path, options = {}) {
    if (!baseUrl) throw new AccountApiError("VITE_API_BASE_URL is not configured.");
    const method = options.method ?? "GET";
    const headers = {};
    const csrf = authApi.getCsrfToken?.();
    if (!SAFE_METHODS.has(method) && csrf) headers["X-CSRF-Token"] = csrf;
    const response = await fetchImpl(`${baseUrl}/api/account${path}`, {
      method,
      headers,
      credentials: "include",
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

  async function loadFavoriteState(targetType, targetId, options = {}) {
    const capabilities = await authApi.loadCapabilities();
    if (!capabilities.accountLibraryEnabled) return { status: "disabled", available: false, favorite: false };
    // Capability reads are public. The cookie-backed auth check remains
    // authoritative whenever the local hint says a customer session may exist.
    if (authApi.hasCustomerSessionHint?.() === false) return { status: "guest", available: false, favorite: false };
    const me = await authApi.fetchMe();
    if (!me) return { status: "guest", available: false, favorite: false };
    let offset = 0;
    do {
      const page = await request(`/favorites?targetType=${targetType}&limit=100&offset=${offset}`, options);
      if (page.data.some((item) => item.targetId === targetId)) return { status: "ready", available: true, favorite: true };
      offset += page.pagination.limit;
      if (offset >= page.pagination.total || offset > 10_000) break;
    } while (!options.signal?.aborted);
    return { status: "ready", available: true, favorite: false };
  }

  async function recordRecentView(targetType, targetId, options = {}) {
    const capabilities = await authApi.loadCapabilities();
    if (!capabilities.accountHistoryEnabled) return false;
    // This hint only suppresses an anonymous probe. The cookie-backed endpoint
    // remains authoritative for authentication and authorization.
    if (authApi.hasCustomerSessionHint?.() === false) return false;
    const me = await authApi.fetchMe();
    if (me?.user?.accountType !== "CUSTOMER") return false;
    const collection = targetType === "PRODUCT" ? "products" : "showrooms";
    await request(`/recently-viewed/${collection}/${encodeURIComponent(targetId)}`, {
      ...options,
      method: "PUT",
    });
    return true;
  }

  function listCollection(path, { targetType, limit = 12, offset = 0, signal } = {}) {
    const query = new URLSearchParams();
    if (targetType) query.set("targetType", targetType);
    query.set("limit", String(limit));
    query.set("offset", String(offset));
    return request(`${path}?${query}`, { signal });
  }

  return {
    loadFavoriteState,
    recordRecentView,
    listFavorites(options) {
      return listCollection("/favorites", options);
    },
    listRecentlyViewed(options) {
      return listCollection("/recently-viewed", options);
    },
    clearRecentlyViewed(options = {}) {
      return request("/recently-viewed", { ...options, method: "DELETE" });
    },
    setFavorite(targetType, targetId, favorite, options = {}) {
      const collection = targetType === "PRODUCT" ? "products" : "showrooms";
      return request(`/favorites/${collection}/${encodeURIComponent(targetId)}`, {
        ...options,
        method: favorite ? "PUT" : "DELETE",
      });
    },
  };
}

async function readJson(response) {
  try { return await response.json(); } catch { return null; }
}

export const accountLibraryApi = createAccountLibraryApi();
