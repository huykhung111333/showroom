import { AccountApiError, accountApi } from "./accountApi.js";

const PROFILE_FIELDS = ["displayName", "locale", "theme", "timezone", "isHistoryEnabled"];
const DEFAULT_REQUEST_TIMEOUT_MS = 15000;
const AVATAR_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;

export function createProfileApi({
  baseUrl = (import.meta.env?.VITE_API_BASE_URL ?? "").replace(/\/+$/, ""),
  csrfTokenProvider = accountApi.getCsrfToken,
  fetchImpl = globalThis.fetch?.bind(globalThis),
} = {}) {
  async function request(path = "/api/profile", options = {}) {
    if (!baseUrl) throw new AccountApiError("VITE_API_BASE_URL is not configured.");
    if (!fetchImpl) throw new AccountApiError("Fetch is not available.");

    const method = options.method ?? "GET";
    const headers = {};
    if (options.body && typeof options.body === "string") headers["Content-Type"] = "application/json";
    const csrfToken = csrfTokenProvider?.();
    if (!new Set(["GET", "HEAD", "OPTIONS"]).has(method) && csrfToken) headers["X-CSRF-Token"] = csrfToken;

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
      response = await fetchImpl(`${baseUrl}${path}`, {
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

  return {
    loadProfile: (options) => request("/api/profile", options),
    updateProfile: (values, options = {}) => request("/api/profile", {
      ...options,
      method: "PATCH",
      body: JSON.stringify(pickProfileFields(values)),
    }),
    listSessions: ({ limit = 20, offset = 0, ...options } = {}) => {
      const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
      return request(`/api/profile/sessions?${query}`, options);
    },
    revokeSession: (sessionId, options = {}) => request(
      `/api/profile/sessions/${encodeURIComponent(sessionId)}`,
      { ...options, method: "DELETE" },
    ),
    revokeOtherSessions: (options = {}) => request("/api/profile/sessions/others", {
      ...options,
      method: "DELETE",
    }),
    changePassword: (values, options = {}) => request("/api/profile/password", {
      ...options,
      method: "PATCH",
      body: JSON.stringify({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      }),
    }),
    startGoogleLink: (currentPassword, options = {}) => request("/api/profile/google/link", {
      ...options,
      method: "POST",
      body: JSON.stringify({ currentPassword }),
    }),
    startGoogleClosure: (options = {}) => request("/api/profile/google/close", {
      ...options,
      method: "POST",
    }),
    initiateAvatarUpload: (file, options = {}) => request("/api/profile/avatar-uploads", {
      ...options,
      method: "POST",
      body: JSON.stringify({ contentType: file.type, sizeBytes: file.size }),
    }),
    async uploadAvatarContent(upload, file, options = {}) {
      const isLocal = upload.uploadUrl.startsWith("/");
      const headers = { ...(upload.headers ?? {}) };
      if (isLocal) {
        const csrfToken = csrfTokenProvider?.();
        if (csrfToken) headers["X-CSRF-Token"] = csrfToken;
      }
      const response = await fetchImpl(isLocal ? `${baseUrl}${upload.uploadUrl}` : upload.uploadUrl, {
        method: "PUT",
        headers,
        body: file,
        ...(isLocal ? { credentials: "include" } : {}),
        signal: options.signal,
      });
      if (!response.ok) {
        const body = await readJson(response);
        throw new AccountApiError(body?.message ?? `Request failed with status ${response.status}`, {
          status: response.status,
          details: body?.details,
          requestId: body?.requestId,
        });
      }
    },
    async completeAvatarUpload(uploadId, options = {}) {
      const payload = await request(`/api/profile/avatar-uploads/${encodeURIComponent(uploadId)}/complete`, { ...options, method: "POST" });
      return { ...payload, avatarUrl: resolveProfileMediaUrl(payload?.avatarUrl, baseUrl) };
    },
    deleteAvatar: (options = {}) => request("/api/profile/avatar", { ...options, method: "DELETE" }),
    resolveAvatarUrl: (url) => resolveProfileMediaUrl(url, baseUrl),
    exportData: (options = {}) => request("/api/profile/export", options),
    closeAccount: (currentPassword, options = {}) => request("/api/profile/close", {
      ...options,
      method: "POST",
      body: JSON.stringify({ currentPassword }),
    }),
  };
}

export function resolveProfileMediaUrl(url, baseUrl = (import.meta.env?.VITE_API_BASE_URL ?? "").replace(/\/+$/, "")) {
  if (!url || !url.startsWith("/")) return url ?? null;
  return `${baseUrl}${url}`;
}

export function validateAvatarFile(file) {
  if (!AVATAR_TYPES.has(file?.type)) return "type";
  if (!Number.isSafeInteger(file?.size) || file.size < 1 || file.size > AVATAR_MAX_BYTES) return "size";
  return null;
}

export function avatarInitials(value) {
  const parts = String(value ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return `${parts[0][0]}${parts.length > 1 ? parts.at(-1)[0] : ""}`.toLocaleUpperCase().slice(0, 2);
}

export function createAvatarPreview(file, urlApi = URL) {
  const url = urlApi.createObjectURL(file);
  let revoked = false;
  return {
    url,
    revoke() {
      if (revoked) return;
      revoked = true;
      urlApi.revokeObjectURL(url);
    },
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
