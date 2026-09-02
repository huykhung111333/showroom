import { AccountApiError, accountApi } from "./accountApi.js";

export function createCommunityApi({
  baseUrl = (import.meta.env?.VITE_API_BASE_URL ?? "").replace(/\/+$/, ""),
  fetchImpl = globalThis.fetch?.bind(globalThis),
  authApi = accountApi,
} = {}) {
  async function request(path, options = {}) {
    if (!baseUrl) throw new AccountApiError("VITE_API_BASE_URL is not configured.");
    const csrf = authApi.getCsrfToken?.();
    const headers = csrf ? { "X-CSRF-Token": csrf } : {};
    if (options.body) headers["Content-Type"] = "application/json";
    const response = await fetchImpl(`${baseUrl}/api/account/community${path}`, {
      method: options.method ?? "GET",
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

  function collectionFor(kind) {
    if (kind === "reviews" || kind === "comments") return kind;
    throw new TypeError("Unknown community collection");
  }

  return {
    list(kind, { limit = 12, offset = 0, signal } = {}) {
      const collection = collectionFor(kind);
      return request(`/${collection}?limit=${encodeURIComponent(limit)}&offset=${encodeURIComponent(offset)}`, { signal });
    },
    update(kind, id, body, options = {}) {
      const collection = collectionFor(kind);
      return request(`/${collection}/${encodeURIComponent(id)}`, { ...options, method: "PATCH", body: { body } });
    },
    remove(kind, id, options = {}) {
      const collection = collectionFor(kind);
      return request(`/${collection}/${encodeURIComponent(id)}`, { ...options, method: "DELETE" });
    },
  };
}

async function readJson(response) {
  try { return await response.json(); } catch { return null; }
}

export const communityApi = createCommunityApi();
