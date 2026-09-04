import { captureApiError, captureFrontendException } from "../monitoring";
import {
  validateProductCatalogResponse,
  validateProductConfigResponse,
  validateProductsResponse,
  validateReleaseNotesResponse,
  validateShowroomCatalogResponse,
} from "../api/responseValidation";
import { normalizeShowroomAdaptiveQuality } from "../quality/showroomAdaptiveQuality.js";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");
const DEFAULT_REQUEST_TIMEOUT_MS = 15000;

export async function fetchPublishedProducts(options = {}) {
  const query = options.query ? `?${options.query}` : "";
  const catalog = validateProductCatalogResponse(await fetchPublicJson(`/products${query}`, options));
  return { ...catalog, data: catalog.data.filter((product) => product.status === "PUBLISHED") };
}

export async function fetchPublishedProduct(productId, options = {}) {
  const path = `/products/${encodeURIComponent(productId)}`;
  const product = validatePublicProducts([await fetchPublicJson(path, options)], path)[0];

  if (product.status !== "PUBLISHED") {
    const error = new Error("Product not found");
    error.status = 404;
    throw error;
  }

  return product;
}

export async function fetchPublishedProductConfig(productId, previewToken, options = {}) {
  if (previewToken && typeof previewToken === "object") {
    options = previewToken;
    previewToken = null;
  }
  const query = previewToken ? `?preview=${encodeURIComponent(previewToken)}` : "";
  const path = `/products/${encodeURIComponent(productId)}/config${query}`;
  return validateProductConfigResponse(await fetchPublicJson(path, options));
}

// Fire-and-forget click analytics (count-only, no PII — see backend
// hotspotClicks.js). Never awaited by the caller and never throws; a lost
// click count must never surface as a viewer error.
export function recordHotspotClick(productId, hotspotId) {
  if (!API_BASE_URL || !productId || !hotspotId) return;
  fetch(`${API_BASE_URL}/api/products/${encodeURIComponent(productId)}/hotspots/${encodeURIComponent(hotspotId)}/click`, {
    method: "POST",
    keepalive: true,
  }).catch(() => {});
}


// Fire-and-forget runtime-path analytics (count-only, no PII — see backend
// tourRuntimeModeCounts.js). Never awaited by the caller and never throws;
// a lost count must never surface as a viewer error. Backs Phase 5/G2's
// "new, adapter and legacy runtime paths are countable" requirement.
export function recordTourRuntimeMode(productId, mode) {
  if (!API_BASE_URL || !productId || !mode) return;
  fetch(`${API_BASE_URL}/api/products/${encodeURIComponent(productId)}/runtime-mode`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode }),
    keepalive: true,
  }).catch(() => {});
}

export async function fetchPublishedShowroom(slugOrId, previewToken, options = {}) {
  const query = previewToken ? `?preview=${encodeURIComponent(previewToken)}` : "";
  return normalizeShowroomAdaptiveQuality(
    await fetchPublicJson(`/showrooms/${encodeURIComponent(slugOrId)}${query}`, options),
  );
}

export async function fetchPublishedShowrooms(options = {}) {
  const query = options.query ? `?${options.query}` : "";
  return validateShowroomCatalogResponse(
    await fetchPublicJson(`/showrooms${query}`, options),
  );
}

export async function fetchPublishedReleaseNotes(options = {}) {
  const query = options.query ? `?${options.query}` : "";
  return validateReleaseNotesResponse(
    await fetchPublicJson(`/release-notes${query}`, options),
  );
}

async function fetchPublicJson(path, options = {}) {
  if (!API_BASE_URL) {
    throw new Error("VITE_API_BASE_URL is not configured.");
  }

  const { cleanup, signal, timedOut } = createRequestSignal(options);
  let response;

  try {
    response = await fetch(`${API_BASE_URL}/api${path}`, { signal });
  } catch (error) {
    cleanup();

    if (timedOut()) {
      const timeoutError = new Error(
        `Request timed out after ${options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS}ms`,
      );
      timeoutError.name = "TimeoutError";
      captureApiError(timeoutError, { path });
      throw timeoutError;
    }

    captureApiError(error, { path });
    throw error;
  }

  cleanup();

  if (!response.ok) {
    const body = await readErrorBody(response);
    const error = new Error(body?.message ?? `Request failed with status ${response.status}`);
    error.status = response.status;
    captureApiError(error, { path });
    throw error;
  }

  try {
    return await response.json();
  } catch (error) {
    captureFrontendException(error, { error_type: "api_validation", api_path: path });
    throw error;
  }
}

function validatePublicProducts(products, path) {
  try {
    return validateProductsResponse(products);
  } catch (error) {
    captureFrontendException(error, {
      error_type: "api_validation",
      api_path: path,
    });
    throw error;
  }
}

async function readErrorBody(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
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
