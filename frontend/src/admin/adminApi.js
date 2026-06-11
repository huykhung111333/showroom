import { validateProductsResponse } from "../api/responseValidation";
import { captureApiError } from "../monitoring";

const API_BASE_URL = normalizeBaseUrl(import.meta.env.VITE_API_BASE_URL);
const DEFAULT_REQUEST_TIMEOUT_MS = 15000;

export async function loadAdminProducts(adminApiKey, options = {}) {
  const products = await fetchJson("/admin/products", {
    ...options,
    adminApiKey,
  });
  return validateProductsResponse(products);
}

export async function loadAdminProductConfig(productId, adminApiKey, options = {}) {
  return fetchJson(`/admin/products/${productId}/config`, {
    ...options,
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

export async function deleteProduct(productId, adminApiKey) {
  await fetchJson(`/products/${productId}`, {
    method: "DELETE",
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

  const headers = {
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(options.adminApiKey
      ? { "x-admin-api-key": options.adminApiKey }
      : {}),
  };

  const { cleanup, signal, timedOut } = createRequestSignal(options);
  let response;

  try {
    response = await fetch(`${API_BASE_URL}/api${path}`, {
      method: options.method ?? "GET",
      body: options.body,
      headers,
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
    try {
      body = await response.json();
    } catch (error) {
      captureApiError(error, { method: options.method, path });
      throw error;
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
