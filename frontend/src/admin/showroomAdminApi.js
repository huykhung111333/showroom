import { captureApiError } from "../monitoring";

const API_BASE_URL = normalizeBaseUrl(import.meta.env.VITE_API_BASE_URL);
const DEFAULT_TIMEOUT_MS = 15000;

// ─── Room Templates ───────────────────────────────────────────────────────────

export function loadRoomTemplates(adminApiKey, options = {}) {
  return fetchJson("/admin/room-templates", { ...options, adminApiKey });
}

export function createRoomTemplate(payload, adminApiKey) {
  return fetchJson("/admin/room-templates", {
    method: "POST",
    body: JSON.stringify(payload),
    adminApiKey,
  });
}

export function updateRoomTemplate(templateId, payload, adminApiKey) {
  return fetchJson(`/admin/room-templates/${encodeURIComponent(templateId)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
    adminApiKey,
  });
}

export async function deleteRoomTemplate(templateId, adminApiKey) {
  await fetchJson(`/admin/room-templates/${encodeURIComponent(templateId)}`, {
    method: "DELETE",
    adminApiKey,
  });
}

// ─── Showrooms ────────────────────────────────────────────────────────────────

export function loadAdminShowrooms(adminApiKey, options = {}) {
  const params = new URLSearchParams();
  if (options.status) params.set("status", options.status);
  if (options.limit) params.set("limit", options.limit);
  if (options.offset) params.set("offset", options.offset);
  const query = params.size > 0 ? `?${params}` : "";
  return fetchJson(`/admin/showrooms${query}`, { ...options, adminApiKey });
}

export function loadAdminShowroom(showroomId, adminApiKey, options = {}) {
  return fetchJson(`/admin/showrooms/${encodeURIComponent(showroomId)}`, {
    ...options,
    adminApiKey,
  });
}

export function createShowroom(payload, adminApiKey) {
  return fetchJson("/admin/showrooms", {
    method: "POST",
    body: JSON.stringify(payload),
    adminApiKey,
  });
}

export function updateShowroom(showroomId, payload, adminApiKey) {
  return fetchJson(`/admin/showrooms/${encodeURIComponent(showroomId)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
    adminApiKey,
  });
}

export function saveShowroomSnapshot(showroomId, snapshot, adminApiKey) {
  return fetchJson(`/admin/showrooms/${encodeURIComponent(showroomId)}/snapshot`, {
    method: "PUT",
    body: JSON.stringify(snapshot),
    adminApiKey,
  });
}

export async function deleteShowroom(showroomId, adminApiKey) {
  await fetchJson(`/admin/showrooms/${encodeURIComponent(showroomId)}`, {
    method: "DELETE",
    adminApiKey,
  });
}

export function cloneShowroom(showroomId, adminApiKey) {
  return fetchJson(`/admin/showrooms/${encodeURIComponent(showroomId)}/clone`, {
    method: "POST",
    adminApiKey,
  });
}

// ─── Lifecycle ────────────────────────────────────────────────────────────────

export function publishShowroom(showroomId, adminApiKey) {
  return fetchJson(`/admin/showrooms/${encodeURIComponent(showroomId)}/publish`, {
    method: "PATCH",
    adminApiKey,
  });
}

export function unpublishShowroom(showroomId, adminApiKey) {
  return fetchJson(`/admin/showrooms/${encodeURIComponent(showroomId)}/unpublish`, {
    method: "PATCH",
    adminApiKey,
  });
}

export function relistShowroom(showroomId, adminApiKey) {
  return fetchJson(`/admin/showrooms/${encodeURIComponent(showroomId)}/relist`, {
    method: "PATCH",
    adminApiKey,
  });
}

export function archiveShowroom(showroomId, adminApiKey) {
  return fetchJson(`/admin/showrooms/${encodeURIComponent(showroomId)}/archive`, {
    method: "PATCH",
    adminApiKey,
  });
}

export function restoreShowroom(showroomId, adminApiKey) {
  return fetchJson(`/admin/showrooms/${encodeURIComponent(showroomId)}/restore`, {
    method: "PATCH",
    adminApiKey,
  });
}

// ─── Publish Validation ───────────────────────────────────────────────────────

export function validateShowroomPublish(showroomId, adminApiKey) {
  return fetchJson(`/admin/showrooms/${encodeURIComponent(showroomId)}/validate-publish`, {
    method: "POST",
    adminApiKey,
  });
}

// ─── Working Copy (Draft while Published) ────────────────────────────────────

export function createShowroomDraft(showroomId, adminApiKey) {
  return fetchJson(`/admin/showrooms/${encodeURIComponent(showroomId)}/draft`, {
    method: "POST",
    adminApiKey,
  });
}

export function updateShowroomDraft(showroomId, snapshot, adminApiKey) {
  return fetchJson(`/admin/showrooms/${encodeURIComponent(showroomId)}/draft`, {
    method: "PATCH",
    body: JSON.stringify(snapshot),
    adminApiKey,
  });
}

export function publishShowroomDraft(showroomId, adminApiKey) {
  return fetchJson(`/admin/showrooms/${encodeURIComponent(showroomId)}/draft/publish`, {
    method: "POST",
    adminApiKey,
  });
}

export async function discardShowroomDraft(showroomId, adminApiKey) {
  await fetchJson(`/admin/showrooms/${encodeURIComponent(showroomId)}/draft`, {
    method: "DELETE",
    adminApiKey,
  });
}

// ─── Product Placements ───────────────────────────────────────────────────────

export function addShowroomProduct(showroomId, payload, adminApiKey) {
  return fetchJson(`/admin/showrooms/${encodeURIComponent(showroomId)}/products`, {
    method: "POST",
    body: JSON.stringify(payload),
    adminApiKey,
  });
}

export function updateShowroomProduct(showroomId, placementId, payload, adminApiKey) {
  return fetchJson(
    `/admin/showrooms/${encodeURIComponent(showroomId)}/products/${encodeURIComponent(placementId)}`,
    { method: "PATCH", body: JSON.stringify(payload), adminApiKey },
  );
}

export async function removeShowroomProduct(showroomId, placementId, adminApiKey) {
  await fetchJson(
    `/admin/showrooms/${encodeURIComponent(showroomId)}/products/${encodeURIComponent(placementId)}`,
    { method: "DELETE", adminApiKey },
  );
}

// ─── Internals ────────────────────────────────────────────────────────────────

function normalizeBaseUrl(value) {
  return (value ?? "").replace(/\/+$/, "");
}

async function fetchJson(path, options = {}) {
  if (!API_BASE_URL) {
    const error = new Error(
      "VITE_API_BASE_URL is not configured. Create frontend/.env from .env.example.",
    );
    captureApiError(error, { method: options.method, path });
    throw error;
  }

  const headers = {
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(options.adminApiKey ? { Authorization: `Bearer ${options.adminApiKey}` } : {}),
  };

  const controller = new AbortController();
  let didTimeout = false;
  const timeoutId = window.setTimeout(() => {
    didTimeout = true;
    controller.abort();
  }, DEFAULT_TIMEOUT_MS);

  const externalSignal = options.signal;
  const abortFromExternal = () => controller.abort(externalSignal?.reason);
  if (externalSignal?.aborted) {
    abortFromExternal();
  } else if (externalSignal) {
    externalSignal.addEventListener("abort", abortFromExternal, { once: true });
  }

  let response;
  try {
    response = await fetch(`${API_BASE_URL}/api${path}`, {
      method: options.method ?? "GET",
      body: options.body,
      headers,
      signal: controller.signal,
    });
  } catch (error) {
    window.clearTimeout(timeoutId);
    externalSignal?.removeEventListener("abort", abortFromExternal);
    if (didTimeout) {
      const timeoutError = new Error(`Request timed out after ${DEFAULT_TIMEOUT_MS}ms`);
      timeoutError.name = "TimeoutError";
      captureApiError(timeoutError, { method: options.method, path });
      throw timeoutError;
    }
    captureApiError(error, { method: options.method, path });
    throw error;
  }

  window.clearTimeout(timeoutId);
  externalSignal?.removeEventListener("abort", abortFromExternal);

  let body = null;
  if (response.status !== 204) {
    body = await response.json().catch(() => null);
  }

  if (!response.ok) {
    const error = new Error(body?.message ?? `Request failed with status ${response.status}`);
    error.status = response.status;
    error.details = body?.details;
    error.requestId = body?.requestId ?? response.headers.get("x-request-id");
    captureApiError(error, { method: options.method, path });
    throw error;
  }

  return body;
}
