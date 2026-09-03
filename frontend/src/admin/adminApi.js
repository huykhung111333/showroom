import { validateProductsResponse } from "../api/responseValidation";
import { captureApiError } from "../monitoring";
import { buildAuthHeaders } from "./authHeaders";
import { getCsrfToken, setCsrfToken } from "./csrfToken";

const API_BASE_URL = normalizeBaseUrl(import.meta.env?.VITE_API_BASE_URL);
const DEFAULT_REQUEST_TIMEOUT_MS = 15000;

// Session login: sets an httpOnly cookie server-side and returns the /me
// payload plus a CSRF token. No token is stored in client-side storage.
export async function loginAdmin(emailOrUsername, password, rememberMe = false) {
  const bootstrap = await fetchJson("/admin/auth/csrf");
  if (!bootstrap?.csrfToken) {
    throw new Error("Admin CSRF bootstrap response missing csrfToken");
  }
  setCsrfToken(bootstrap.csrfToken);

  const me = await fetchJson("/admin/auth/login", {
    method: "POST",
    body: JSON.stringify({ emailOrUsername, password, rememberMe }),
  });
  setCsrfToken(me?.csrfToken);
  return me;
}

export async function fetchMe() {
  const me = await fetchJson("/admin/auth/me");
  setCsrfToken(me?.csrfToken);
  return me;
}

export async function logoutAdmin() {
  try {
    await fetchJson("/admin/auth/logout", { method: "POST" });
  } finally {
    setCsrfToken(null);
  }
}

// --- Release notes ---

export function loadAdminReleaseNotes(adminApiKey, options = {}) {
  const params = new URLSearchParams();
  if (options.status) params.set("status", options.status);
  params.set("limit", String(options.limit ?? 50));
  params.set("offset", String(options.offset ?? 0));
  return fetchJson(`/admin/release-notes?${params}`, { ...options, adminApiKey });
}

export function loadAdminReleaseNote(id, adminApiKey, options = {}) {
  return fetchJson(`/admin/release-notes/${encodeURIComponent(id)}`, { ...options, adminApiKey });
}

export function createReleaseNote(payload, adminApiKey) {
  return fetchJson("/admin/release-notes", { method: "POST", body: JSON.stringify(payload), adminApiKey });
}

export function updateReleaseNote(id, payload, adminApiKey) {
  return fetchJson(`/admin/release-notes/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(payload), adminApiKey });
}

export function publishReleaseNote(id, adminApiKey) {
  return fetchJson(`/admin/release-notes/${encodeURIComponent(id)}/publish`, { method: "POST", adminApiKey });
}

export function archiveReleaseNote(id, adminApiKey) {
  return fetchJson(`/admin/release-notes/${encodeURIComponent(id)}/archive`, { method: "POST", adminApiKey });
}

// --- Community moderation ---

export function loadCommunityModerationPage(collection, adminApiKey, options = {}) {
  const safeCollection = communityCollection(collection);
  const params = new URLSearchParams();
  if (options.status) params.set("status", options.status);
  params.set("limit", String(options.limit ?? 20));
  params.set("offset", String(options.offset ?? 0));
  return fetchJson(`/admin/community/${safeCollection}?${params}`, { ...options, adminApiKey }).then(validateAdminListEnvelope);
}

export function moderateCommunityContent(collection, id, payload, adminApiKey) {
  const safeCollection = communityCollection(collection);
  return fetchJson(`/admin/community/${safeCollection}/${encodeURIComponent(id)}/moderation`, {
    method: "PATCH",
    body: JSON.stringify(payload),
    adminApiKey,
  });
}

function communityCollection(collection) {
  if (collection === "reviews" || collection === "comments") return collection;
  throw new TypeError("Unknown community collection");
}

function validateAdminListEnvelope(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("Admin list API must return an object");
  }
  if (!Array.isArray(value.data)) {
    throw new TypeError("Admin list API data must be an array");
  }
  for (const name of ["total", "limit", "offset"]) {
    if (!Number.isInteger(value[name]) || value[name] < 0) {
      throw new TypeError(`Admin list API ${name} must be a non-negative integer`);
    }
  }
  return value;
}

// Self-service password change. Also the only way out of a fresh account's
// forced PENDING_PASSWORD_CHANGE status (see AdminApp's login gate).
export async function changePassword(currentPassword, newPassword) {
  const me = await fetchJson("/admin/auth/change-password", {
    method: "POST",
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  setCsrfToken(me?.csrfToken);
  return me;
}

// --- Organizations ---

export function loadOrganizations(adminApiKey, options = {}) {
  const params = new URLSearchParams();
  for (const name of ["status", "q", "sort", "order", "limit", "offset"]) {
    if (options[name] !== undefined && options[name] !== "") params.set(name, options[name]);
  }
  const query = params.size > 0 ? `?${params}` : "";
  return fetchJson(`/admin/organizations${query}`, { ...options, adminApiKey });
}

export function createOrganization(payload, adminApiKey) {
  return fetchJson("/admin/organizations", { method: "POST", body: JSON.stringify(payload), adminApiKey });
}

export function setOrganizationEnabled(id, enabled, adminApiKey) {
  return fetchJson(`/admin/organizations/${encodeURIComponent(id)}/${enabled ? "enable" : "disable"}`, {
    method: "POST",
    adminApiKey,
  });
}

// --- Users ---

export function loadUsers(adminApiKey, options = {}) {
  const params = new URLSearchParams();
  for (const name of ["organizationId", "role", "status", "q", "sort", "order", "limit", "offset"]) {
    if (options[name] !== undefined && options[name] !== "") params.set(name, options[name]);
  }
  const query = params.size > 0 ? `?${params}` : "";
  return fetchJson(`/admin/users${query}`, { ...options, adminApiKey });
}

export function createUser(payload, adminApiKey) {
  return fetchJson("/admin/users", { method: "POST", body: JSON.stringify(payload), adminApiKey });
}

export function updateUser(id, payload, adminApiKey) {
  return fetchJson(`/admin/users/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
    adminApiKey,
  });
}

export function setUserEnabled(id, enabled, adminApiKey) {
  return fetchJson(`/admin/users/${encodeURIComponent(id)}/${enabled ? "enable" : "disable"}`, {
    method: "POST",
    adminApiKey,
  });
}

export async function loadAdminProducts(adminApiKey, options = {}) {
  const params = new URLSearchParams();
  if (options.status) params.set("status", options.status);
  if (options.assetId) params.set("assetId", options.assetId);
  const query = params.size > 0 ? `?${params}` : "";
  const products = await fetchJson(`/admin/products${query}`, {
    ...options,
    adminApiKey,
  });
  return validateProductsResponse(products);
}

export async function loadAdminProductsPage(adminApiKey, options = {}) {
  const params = new URLSearchParams();
  if (options.status) params.set("status", options.status);
  if (options.assetId) params.set("assetId", options.assetId);
  if (options.q) params.set("q", options.q);
  if (options.sort) params.set("sort", options.sort);
  if (options.order) params.set("order", options.order);
  if (options.limit !== undefined) params.set("limit", String(options.limit));
  if (options.offset !== undefined) params.set("offset", String(options.offset));
  const query = params.size > 0 ? `?${params}` : "";
  const response = await fetchJson(`/admin/products${query}`, { ...options, adminApiKey });
  return { data: validateProductsResponse(response.data ?? []), total: response.total ?? 0 };
}

export function loadProductStatusCounts(adminApiKey, options = {}) {
  return fetchJson("/admin/products/status-counts", { ...options, adminApiKey });
}

export async function loadAdminProductConfig(productId, adminApiKey, options = {}) {
  return fetchJson(`/admin/products/${productId}/config`, {
    ...options,
    adminApiKey,
  });
}

// Server returns a bounded envelope { data, total, limit, offset }. Use this
// when you need the total/paging metadata (admin list UI).
export async function loadAdminAssetsPage(adminApiKey, options = {}) {
  const params = new URLSearchParams();
  if (options.kind) params.set("kind", options.kind);
  if (options.status) params.set("status", options.status);
  if (options.sizeFilter) params.set("sizeFilter", options.sizeFilter);
  if (options.validated) params.set("validated", options.validated);
  if (options.q) params.set("q", options.q);
  if (options.sort) params.set("sort", options.sort);
  if (options.order) params.set("order", options.order);
  // The list is always bounded server-side; default to the max page so pickers
  // that want "as many as possible" still get a single bounded request.
  params.set("limit", String(options.limit ?? 100));
  if (options.offset !== undefined) params.set("offset", String(options.offset));
  if (options.excludePreviewOutputs) params.set("excludePreviewOutputs", "true");
  if (options.tags?.length) params.set("tags", options.tags.join(","));
  const res = await fetchJson(`/admin/assets?${params}`, { ...options, adminApiKey });
  // Tolerate either the envelope or a bare array (older/other callers).
  return Array.isArray(res) ? { data: res, total: res.length, limit: res.length, offset: 0 } : res;
}

// Convenience: the data array only. Keeps every existing array-based consumer
// working while the request stays bounded.
export async function loadAdminAssets(adminApiKey, options = {}) {
  const page = await loadAdminAssetsPage(adminApiKey, options);
  return page.data;
}

export function loadAdminAsset(assetId, adminApiKey, options = {}) {
  return fetchJson(`/admin/assets/${encodeURIComponent(assetId)}`, {
    ...options,
    adminApiKey,
  });
}

export function loadAssetStatusCounts(adminApiKey, options = {}) {
  return fetchJson("/admin/assets/status-counts", { ...options, adminApiKey });
}

// Catalog-wide triage (missing previews, failed previews, oversized assets),
// each as { total, items } — total covers every matching asset, not just
// the current list page; items is a bounded preview list for the dashboard.
export function loadAssetTriage(adminApiKey, options = {}) {
  return fetchJson("/admin/assets/triage", { ...options, adminApiKey });
}

export function loadUploadCapabilities(adminApiKey, options = {}) {
  return fetchJson("/admin/uploads/capabilities", { ...options, adminApiKey });
}

export function createUpload(payload, adminApiKey) {
  if (payload.assetId) {
    return fetchJson("/admin/uploads", {
      method: "POST",
      body: JSON.stringify(payload),
      adminApiKey,
    });
  }
  return createUploadSession(payload, adminApiKey);
}

export function completeUpload(assetId, adminApiKey) {
  const uploadId = parseUploadSessionHandle(assetId);
  if (uploadId) {
    return fetchJson(`/admin/uploads/sessions/${encodeURIComponent(uploadId)}/complete`, {
      method: "POST",
      adminApiKey,
    }).then((result) => {
      clearUploadSessionRecord(uploadId);
      return result.asset;
    });
  }
  return fetchJson(`/admin/uploads/${encodeURIComponent(assetId)}/complete`, {
    method: "POST",
    adminApiKey,
  });
}

export function cancelUpload(assetId, adminApiKey) {
  const uploadId = parseUploadSessionHandle(assetId);
  if (uploadId) {
    return fetchJson(`/admin/uploads/sessions/${encodeURIComponent(uploadId)}/cancel`, {
      method: "POST",
      adminApiKey,
    }).then((result) => {
      clearUploadSessionRecord(uploadId);
      return result.asset ?? { id: assetId, status: result.status };
    });
  }
  return fetchJson(`/admin/uploads/${encodeURIComponent(assetId)}/cancel`, {
    method: "POST",
    adminApiKey,
  });
}

export function uploadAssetFile(upload, file, { onProgress, signal } = {}) {
  if (upload?.alreadyCompleted) {
    onProgress?.(100);
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    const abort = () => request.abort();
    request.open(upload.method, upload.url);
    for (const [name, value] of Object.entries(upload.headers ?? {})) {
      request.setRequestHeader(name, value);
    }
    request.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) onProgress?.(Math.round((event.loaded / event.total) * 100));
    });
    request.addEventListener("load", () => {
      signal?.removeEventListener("abort", abort);
      if (request.status >= 200 && request.status < 300) resolve();
      else reject(new Error(`Direct upload failed with status ${request.status}`));
    });
    request.addEventListener("error", () => reject(new Error("Direct upload failed")));
    request.addEventListener("abort", () => {
      const error = new Error("Upload cancelled");
      error.name = "AbortError";
      reject(error);
    });
    signal?.addEventListener("abort", abort, { once: true });
    request.send(file);
  });
}

export function createAsset(payload, adminApiKey) {
  return fetchJson("/admin/assets", {
    method: "POST",
    body: JSON.stringify(payload),
    adminApiKey,
  });
}

export function updateAsset(assetId, payload, adminApiKey) {
  return fetchJson(`/admin/assets/${encodeURIComponent(assetId)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
    adminApiKey,
  });
}

export function validateAsset(assetId, adminApiKey) {
  return fetchJson(`/admin/assets/${encodeURIComponent(assetId)}/validate`, {
    method: "POST",
    adminApiKey,
  });
}

export function regenerateAssetPreview(assetId, adminApiKey) {
  return fetchJson(`/admin/assets/${encodeURIComponent(assetId)}/preview/regenerate`, {
    method: "POST",
    adminApiKey,
  });
}

export function attachAssetPreviewImage(assetId, imageAssetId, adminApiKey) {
  return fetchJson(`/admin/assets/${encodeURIComponent(assetId)}/preview/image`, {
    method: "POST",
    body: JSON.stringify({ imageAssetId }),
    adminApiKey,
  });
}

export function backfillAssetPreviews(payload, adminApiKey) {
  return fetchJson("/admin/assets/preview/backfill", {
    method: "POST",
    body: JSON.stringify(payload),
    adminApiKey,
  });
}

export async function validateAllAssets(adminApiKey, options = {}) {
  let runId = null;
  let consecutiveIdleBatches = 0;
  let requests = 0;

  while (true) {
    const response = await fetchJson("/admin/assets/validate-all", {
      method: "POST",
      body: JSON.stringify(runId ? { runId } : {}),
      adminApiKey,
      signal: options.signal,
    });
    requests += 1;
    options.onProgress?.(response);

    // A response without the additive run fields is from an older backend.
    if (response?.complete !== false) return response;
    if (!response.runId) throw new Error("Asset validation response is missing runId");

    runId = response.runId;
    const batchProcessed = Number(response.batch?.processed ?? 0);
    consecutiveIdleBatches = batchProcessed > 0 ? 0 : consecutiveIdleBatches + 1;
    if (consecutiveIdleBatches > 5) {
      throw new Error("Asset validation run did not make progress");
    }

    const expectedRequests = Math.ceil(
      Number(response.total ?? 0) / Math.max(1, Number(response.batchLimit ?? 50)),
    );
    if (requests > Math.max(10, expectedRequests + 10)) {
      throw new Error("Asset validation run exceeded its expected batch count");
    }

    if (batchProcessed === 0) {
      await wait(Math.min(5000, Math.max(250, Number(response.retryAfterMs ?? 1000))));
    }
  }
}

async function createUploadSession(payload, adminApiKey) {
  const fingerprint = uploadPayloadFingerprint(payload);
  const stored = readUploadSessionRecords();
  const idempotencyKey = stored[fingerprint]?.idempotencyKey ?? createUuid();
  stored[fingerprint] = { idempotencyKey, uploadId: stored[fingerprint]?.uploadId ?? null };
  writeUploadSessionRecords(stored);

  let result;
  try {
    result = await fetchJson("/admin/uploads/sessions", {
      method: "POST",
      body: JSON.stringify({ ...payload, idempotencyKey }),
      adminApiKey,
    });
  } catch (error) {
    if (error?.status === 409) {
      delete stored[fingerprint];
      writeUploadSessionRecords(stored);
    }
    throw error;
  }
  stored[fingerprint] = { idempotencyKey, uploadId: result.uploadId };
  writeUploadSessionRecords(stored);
  return {
    ...result,
    asset: {
      id: uploadSessionHandle(result.uploadId),
      key: result.asset?.key ?? payload.key,
      kind: result.asset?.kind ?? payload.kind,
      status: result.asset?.status ?? "PENDING",
    },
    upload: result.asset ? { alreadyCompleted: true } : result.upload,
  };
}

const UPLOAD_SESSION_HANDLE_PREFIX = "upload-session:";
const UPLOAD_SESSION_STORAGE_KEY = "showroom.asset-upload-sessions.v1";

function uploadSessionHandle(uploadId) {
  return `${UPLOAD_SESSION_HANDLE_PREFIX}${uploadId}`;
}

function parseUploadSessionHandle(value) {
  return typeof value === "string" && value.startsWith(UPLOAD_SESSION_HANDLE_PREFIX)
    ? value.slice(UPLOAD_SESSION_HANDLE_PREFIX.length)
    : null;
}

function uploadPayloadFingerprint(payload) {
  const normalized = {
    key: payload.key,
    kind: payload.kind,
    filename: payload.filename,
    declaredSizeBytes: payload.declaredSizeBytes,
    declaredContentType: payload.declaredContentType,
    name: payload.name ?? null,
    description: payload.description ?? null,
    tags: [...(payload.tags ?? [])].sort(),
  };
  return JSON.stringify(normalized);
}

function readUploadSessionRecords() {
  try {
    const parsed = JSON.parse(globalThis.sessionStorage?.getItem(UPLOAD_SESSION_STORAGE_KEY) ?? "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeUploadSessionRecords(records) {
  try {
    globalThis.sessionStorage?.setItem(UPLOAD_SESSION_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Storage denial must not make uploading unavailable; the backend's unique
    // constraint still protects explicit retries carrying the same key.
  }
}

function clearUploadSessionRecord(uploadId) {
  const records = readUploadSessionRecords();
  for (const [fingerprint, record] of Object.entries(records)) {
    if (record?.uploadId === uploadId) delete records[fingerprint];
  }
  writeUploadSessionRecords(records);
}

function createUuid() {
  if (typeof globalThis.crypto?.randomUUID === "function") return globalThis.crypto.randomUUID();
  throw new Error("Secure UUID generation is unavailable");
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export async function deleteAsset(assetId, adminApiKey) {
  await fetchJson(`/admin/assets/${encodeURIComponent(assetId)}`, {
    method: "DELETE",
    adminApiKey,
  });
}

export function deleteInvalidAssets(adminApiKey) {
  return fetchJson("/admin/assets/delete-invalid", { method: "POST", adminApiKey });
}

export function loadAdminEnvironments(adminApiKey, options = {}) {
  const params = new URLSearchParams();
  if (options.status) params.set("status", options.status);
  if (options.isDefault !== undefined) params.set("isDefault", String(options.isDefault));
  if (options.q) params.set("q", options.q);
  if (options.sort) params.set("sort", options.sort);
  if (options.order) params.set("order", options.order);
  // Omitting limit/offset keeps the existing unpaginated plain-array response
  // (ShowroomEditorPage.jsx's environment-preset picker relies on this — see
  // adminEnvironmentRoutes.js). Only pass them when a caller actually wants
  // the paginated { data, total, limit, offset } envelope.
  if (options.limit !== undefined) params.set("limit", String(options.limit));
  if (options.offset !== undefined) params.set("offset", String(options.offset));
  const query = params.size > 0 ? `?${params}` : "";
  return fetchJson(`/admin/environments${query}`, { ...options, adminApiKey });
}

export function loadAdminEnvironment(environmentId, adminApiKey, options = {}) {
  return fetchJson(`/admin/environments/${encodeURIComponent(environmentId)}`, {
    ...options,
    adminApiKey,
  });
}

export function loadAuditEvents(adminApiKey, options = {}) {
  const params = new URLSearchParams();
  for (const name of ["action", "targetType", "targetId", "actorUserId", "actorEmail", "organizationId", "success", "limit", "offset"]) {
    if (options[name] !== undefined && options[name] !== "") {
      params.set(name, options[name]);
    }
  }
  const query = params.size > 0 ? `?${params}` : "";
  return fetchJson(`/admin/audit-events${query}`, { ...options, adminApiKey });
}

export function loadAdminShowrooms(adminApiKey, options = {}) {
  const params = new URLSearchParams();
  if (options.status) params.set("status", options.status);
  if (options.spaceType) params.set("spaceType", options.spaceType);
  if (options.q) params.set("q", options.q);
  if (options.sort) params.set("sort", options.sort);
  if (options.order) params.set("order", options.order);
  if (options.limit) params.set("limit", options.limit);
  if (options.offset) params.set("offset", String(options.offset));
  const query = params.size > 0 ? `?${params}` : "";
  return fetchJson(`/admin/showrooms${query}`, { ...options, adminApiKey });
}

export function loadShowroomStatusCounts(adminApiKey, options = {}) {
  return fetchJson("/admin/showrooms/status-counts", { ...options, adminApiKey });
}

export function createEnvironment(payload, adminApiKey) {
  return fetchJson("/admin/environments", {
    method: "POST",
    body: JSON.stringify(payload),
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

export function getShowroomEditorData(showroomId, adminApiKey, options = {}) {
  return fetchJson(`/admin/showrooms/${encodeURIComponent(showroomId)}/editor`, {
    ...options,
    adminApiKey,
  });
}

export function patchShowroomDraft(showroomId, configPatch, version, adminApiKey) {
  return fetchJson(`/admin/showrooms/${encodeURIComponent(showroomId)}/draft`, {
    method: "PATCH",
    body: JSON.stringify({ config: configPatch, version }),
    adminApiKey,
  });
}

export function validateShowroomEditor(showroomId, adminApiKey) {
  return fetchJson(`/admin/showrooms/${encodeURIComponent(showroomId)}/validate`, {
    method: "POST",
    adminApiKey,
  });
}

export function publishShowroomEditor(showroomId, adminApiKey) {
  return fetchJson(`/admin/showrooms/${encodeURIComponent(showroomId)}/publish`, {
    method: "POST",
    adminApiKey,
  });
}

export function listShowroomReviews(showroomId, adminApiKey) {
  return fetchJson(`/admin/showrooms/${encodeURIComponent(showroomId)}/reviews`, { adminApiKey });
}

export function submitShowroomReview(showroomId, comment, adminApiKey) {
  return fetchJson(`/admin/showrooms/${encodeURIComponent(showroomId)}/reviews`, {
    method: "POST",
    body: JSON.stringify(comment ? { comment } : {}),
    adminApiKey,
  });
}

export function approveShowroomReview(showroomId, reviewId, adminApiKey) {
  return fetchJson(
    `/admin/showrooms/${encodeURIComponent(showroomId)}/reviews/${encodeURIComponent(reviewId)}/approve`,
    { method: "POST", adminApiKey },
  );
}

export function rejectShowroomReview(showroomId, reviewId, comment, adminApiKey) {
  return fetchJson(
    `/admin/showrooms/${encodeURIComponent(showroomId)}/reviews/${encodeURIComponent(reviewId)}/reject`,
    { method: "POST", body: JSON.stringify(comment ? { comment } : {}), adminApiKey },
  );
}

export function cancelShowroomReview(showroomId, reviewId, adminApiKey) {
  return fetchJson(
    `/admin/showrooms/${encodeURIComponent(showroomId)}/reviews/${encodeURIComponent(reviewId)}/cancel`,
    { method: "POST", adminApiKey },
  );
}

export function overrideShowroomReview(showroomId, reviewId, adminApiKey) {
  return fetchJson(
    `/admin/showrooms/${encodeURIComponent(showroomId)}/reviews/${encodeURIComponent(reviewId)}/override-publish`,
    { method: "POST", adminApiKey },
  );
}

export function setShowroomStatus(showroomId, status, adminApiKey) {
  return fetchJson(`/admin/showrooms/${encodeURIComponent(showroomId)}/status`, {
    method: "POST",
    body: JSON.stringify({ status }),
    adminApiKey,
  });
}

export function duplicateShowroom(showroomId, name, adminApiKey) {
  return fetchJson(`/admin/showrooms/${encodeURIComponent(showroomId)}/duplicate`, {
    method: "POST",
    body: JSON.stringify({ name }),
    adminApiKey,
  });
}

export async function deleteShowroom(showroomId, adminApiKey) {
  await fetchJson(`/admin/showrooms/${encodeURIComponent(showroomId)}`, {
    method: "DELETE",
    adminApiKey,
  });
}

export function loadShowroomTemplates(adminApiKey, options = {}) {
  return fetchJson("/admin/showroom-templates", { ...options, adminApiKey });
}

export function updateEnvironment(environmentId, payload, adminApiKey) {
  return fetchJson(`/admin/environments/${encodeURIComponent(environmentId)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
    adminApiKey,
  });
}

export async function deleteEnvironment(environmentId, adminApiKey) {
  await fetchJson(`/admin/environments/${encodeURIComponent(environmentId)}`, {
    method: "DELETE",
    adminApiKey,
  });
}

export async function createProductWithConfig(payload, adminApiKey) {
  return fetchJson("/products/with-config", {
    method: "POST",
    body: JSON.stringify(payload),
    adminApiKey,
  });
}

export async function updateProductConfig(productId, payload, adminApiKey) {
  return fetchJson(`/products/${productId}/config`, {
    method: "PATCH",
    body: JSON.stringify(payload),
    adminApiKey,
  });
}

export function replaceProductModelAsset(productId, assetId, adminApiKey) {
  return fetchJson(`/admin/products/${encodeURIComponent(productId)}/model-asset`, {
    method: "PATCH",
    body: JSON.stringify({ assetId }),
    adminApiKey,
  });
}

export function replaceEnvironmentHdrAsset(environmentId, assetId, adminApiKey) {
  return fetchJson(`/admin/environments/${encodeURIComponent(environmentId)}/hdr-asset`, {
    method: "PATCH",
    body: JSON.stringify({ assetId }),
    adminApiKey,
  });
}

export async function deleteProduct(productId, adminApiKey) {
  await fetchJson(`/products/${productId}`, {
    method: "DELETE",
    adminApiKey,
  });
}

export function createProductDraft(name, adminApiKey, options = {}) {
  return fetchJson("/admin/products", {
    method: "POST",
    body: JSON.stringify({ name, ...(options.modelAssetId ? { modelAssetId: options.modelAssetId } : {}) }),
    adminApiKey,
  });
}

export function getProductEditorData(productId, adminApiKey, options = {}) {
  return fetchJson(`/admin/products/${encodeURIComponent(productId)}/editor`, {
    ...options,
    adminApiKey,
  });
}

export function patchProductDraft(productId, configPatch, adminApiKey) {
  return fetchJson(`/admin/products/${encodeURIComponent(productId)}/draft`, {
    method: "PATCH",
    body: JSON.stringify({ config: configPatch }),
    adminApiKey,
  });
}

export function validateProductEditor(productId, adminApiKey) {
  return fetchJson(`/admin/products/${encodeURIComponent(productId)}/validate`, {
    method: "POST",
    adminApiKey,
  });
}

export function publishProductEditor(productId, adminApiKey) {
  return fetchJson(`/admin/products/${encodeURIComponent(productId)}/publish`, {
    method: "POST",
    adminApiKey,
  });
}

export function listProductReviews(productId, adminApiKey) {
  return fetchJson(`/admin/products/${encodeURIComponent(productId)}/reviews`, { adminApiKey });
}

export function submitProductReview(productId, comment, adminApiKey) {
  return fetchJson(`/admin/products/${encodeURIComponent(productId)}/reviews`, {
    method: "POST",
    body: JSON.stringify(comment ? { comment } : {}),
    adminApiKey,
  });
}

export function approveProductReview(productId, reviewId, adminApiKey) {
  return fetchJson(
    `/admin/products/${encodeURIComponent(productId)}/reviews/${encodeURIComponent(reviewId)}/approve`,
    { method: "POST", adminApiKey },
  );
}

export function rejectProductReview(productId, reviewId, comment, adminApiKey) {
  return fetchJson(
    `/admin/products/${encodeURIComponent(productId)}/reviews/${encodeURIComponent(reviewId)}/reject`,
    { method: "POST", body: JSON.stringify(comment ? { comment } : {}), adminApiKey },
  );
}

export function cancelProductReview(productId, reviewId, adminApiKey) {
  return fetchJson(
    `/admin/products/${encodeURIComponent(productId)}/reviews/${encodeURIComponent(reviewId)}/cancel`,
    { method: "POST", adminApiKey },
  );
}

export function overrideProductReview(productId, reviewId, adminApiKey) {
  return fetchJson(
    `/admin/products/${encodeURIComponent(productId)}/reviews/${encodeURIComponent(reviewId)}/override-publish`,
    { method: "POST", adminApiKey },
  );
}

export function listPublishReviews(adminApiKey, params = {}) {
  const qs = new URLSearchParams();
  for (const key of ["status", "targetType", "organizationId", "limit", "offset"]) {
    if (params[key] !== undefined && params[key] !== "") qs.set(key, params[key]);
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return fetchJson(`/admin/publish-reviews${suffix}`, { ...params, adminApiKey });
}

export function revertProductDraft(productId, adminApiKey) {
  return fetchJson(`/admin/products/${encodeURIComponent(productId)}/revert`, {
    method: "POST",
    adminApiKey,
  });
}

export function duplicateProduct(productId, newName, adminApiKey) {
  return fetchJson(`/admin/products/${encodeURIComponent(productId)}/duplicate`, {
    method: "POST",
    body: JSON.stringify({ name: newName }),
    adminApiKey,
  });
}

export function getProductPresets(adminApiKey, category) {
  const qs = category ? `?category=${encodeURIComponent(category)}` : "";
  return fetchJson(`/admin/product-presets${qs}`, { adminApiKey });
}

export function applyProductPreset(productId, presetId, mergeMode, adminApiKey) {
  return fetchJson(`/admin/products/${encodeURIComponent(productId)}/preset`, {
    method: "POST",
    body: JSON.stringify({ presetId, mergeMode }),
    adminApiKey,
  });
}

export function publishProduct(productId, adminApiKey) {
  return updateProductLifecycle(productId, "publish", adminApiKey);
}

export function unpublishProduct(productId, adminApiKey) {
  return updateProductLifecycle(productId, "unpublish", adminApiKey);
}

export function archiveProduct(productId, adminApiKey) {
  return updateProductLifecycle(productId, "archive", adminApiKey);
}

function updateProductLifecycle(productId, action, adminApiKey) {
  return fetchJson(`/admin/products/${productId}/${action}`, {
    method: "PATCH",
    adminApiKey,
  });
}

async function fetchJson(path, options = {}) {
  if (!API_BASE_URL) {
    const error = new Error(
      "VITE_API_BASE_URL is not configured. Create frontend/.env from .env.example.",
    );
    captureApiError(error, { method: options.method, path });
    throw error;
  }

  const headers = buildAuthHeaders({
    method: options.method ?? "GET",
    adminApiKey: options.adminApiKey,
    hasBody: Boolean(options.body),
    csrfToken: getCsrfToken(),
  });

  const { cleanup, signal, timedOut } = createRequestSignal(options);
  let response;

  try {
    response = await fetch(`${API_BASE_URL}/api${path}`, {
      method: options.method ?? "GET",
      body: options.body,
      headers,
      credentials: "include",
      signal,
    });
  } catch (error) {
    cleanup();

    if (timedOut()) {
      const timeoutError = new Error(
        `Request timed out after ${options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS}ms`,
      );
      timeoutError.name = "TimeoutError";
      captureApiError(timeoutError, { method: options.method, path });
      throw timeoutError;
    }

    captureApiError(error, { method: options.method, path });
    throw error;
  }

  cleanup();

  let body = null;

  if (response.status !== 204) {
    const text = await response.text();
    if (text) {
      try {
        body = JSON.parse(text);
      } catch (error) {
        if (response.ok) {
          captureApiError(error, { method: options.method, path });
          throw error;
        }
        body = { message: text };
      }
    }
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

function normalizeBaseUrl(value) {
  return (value ?? "").replace(/\/+$/, "");
}

function createRequestSignal({ signal: externalSignal, timeoutMs } = {}) {
  const controller = new AbortController();
  const requestTimeoutMs = timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  let didTimeout = false;

  const abortFromExternalSignal = () => {
    controller.abort(externalSignal?.reason);
  };

  if (externalSignal?.aborted) {
    abortFromExternalSignal();
  } else if (externalSignal) {
    externalSignal.addEventListener("abort", abortFromExternalSignal, {
      once: true,
    });
  }

  const timeoutId = window.setTimeout(() => {
    didTimeout = true;
    controller.abort();
  }, requestTimeoutMs);

  return {
    signal: controller.signal,
    timedOut: () => didTimeout,
    cleanup: () => {
      window.clearTimeout(timeoutId);
      externalSignal?.removeEventListener("abort", abortFromExternalSignal);
    },
  };
}
