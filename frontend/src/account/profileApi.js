import { AccountApiError, accountApi } from "./accountApi.js";

const PROFILE_FIELDS = ["displayName", "locale", "theme", "timezone", "isHistoryEnabled"];
const DEFAULT_REQUEST_TIMEOUT_MS = 15000;

export function createProfileApi({
  baseUrl = (import.meta.env?.VITE_API_BASE_URL ?? "").replace(/\/+$/, ""),
  csrfTokenProvider = accountApi.getCsrfToken,
  fetchImpl = globalThis.fetch?.bind(globalThis),
} = {}) {
  async function request(options = {}) {
    if (!baseUrl) throw new AccountApiError("VITE_API_BASE_URL is not configured.");
    if (!fetchImpl) throw new AccountApiError("Fetch is not available.");

    const method = options.method ?? "GET";
    const headers = {};
    if (options.body) headers["Content-Type"] = "application/json";
    const csrfToken = csrfTokenProvider?.();
    if (method === "PATCH" && csrfToken) headers["X-CSRF-Token"] = csrfToken;

    const controller = new AbortController();
    let timedOut = false;
    const abortFromCaller = () => controller.abort(options.signal?.reason);
    if (options.signal?.aborted) abortFromCaller();
    else options.signal?.addEventListener("abort", abortFromCaller, { once: true });
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS);

    let response;
    try {
      response = await fetchImpl(`${baseUrl}/api/profile`, {
        method,
        body: options.body,
        headers,
        credentials: "include",
        signal: controller.signal,
      });
    } catch (error) {
      if (timedOut) {
        const timeoutError = new AccountApiError("Request timed out.");
        timeoutError.name = "TimeoutError";
        throw timeoutError;
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
      options.signal?.removeEventListener("abort", abortFromCaller);
    }

    const body = await readJson(response);
    if (!response.ok) {
      throw new AccountApiError(body?.message ?? `Request failed with status ${response.status}`, {
        status: response.status,
        details: body?.details,
        requestId: body?.requestId,
      });
    }
    return body;
  }

  return {
    loadProfile: (options) => request(options),
    updateProfile: (values, options = {}) => request({
      ...options,
      method: "PATCH",
      body: JSON.stringify(pickProfileFields(values)),
    }),
  };
}

export function pickProfileFields(values = {}) {
  return Object.fromEntries(
    PROFILE_FIELDS
      .filter((field) => Object.hasOwn(values, field))
      .map((field) => [field, values[field]]),
  );
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export const profileApi = createProfileApi();
