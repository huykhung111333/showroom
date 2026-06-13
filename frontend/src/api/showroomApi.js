import { applyEnvironments } from "../config/environmentConfig";
import { captureApiError, captureFrontendException } from "../monitoring";
import {
  validateEnvironmentsResponse,
  validateProductConfigResponse,
  validateProductsResponse,
} from "./responseValidation";

const API_BASE_URL = normalizeBaseUrl(import.meta.env.VITE_API_BASE_URL);
const DEFAULT_REQUEST_TIMEOUT_MS = 15000;

async function fetchJson(path, options = {}) {
  if (!API_BASE_URL) {
    const error = new Error(
      "VITE_API_BASE_URL is not configured. Create frontend/.env from .env.example.",
    );
    captureApiError(error, { path });
    throw error;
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
    const error = new Error(
      body?.message ?? `Request failed with status ${response.status}`,
    );
    error.status = response.status;
    error.requestId = body?.requestId ?? response.headers.get("x-request-id");
    captureApiError(error, { path });
    throw error;
  }

  try {
    return await response.json();
  } catch (error) {
    captureApiError(error, { path });
    throw error;
  }
}

export function fetchProductConfig(productId, options) {
  return fetchJson(`/products/${productId}/config`, options).then((product) => {
    try {
      return validateProductConfigResponse(product);
    } catch (error) {
      console.warn("Malformed product config response:", error, product);
      captureFrontendException(error, {
        error_type: "api_validation",
        api_path: "/products/:id/config",
      });
      throw error;
    }
  });
}

export function fetchProducts(options) {
  return fetchJson("/products", options).then((products) => {
    try {
      return validateProductsResponse(products);
    } catch (error) {
      console.warn("Malformed products list response:", error, products);
      captureFrontendException(error, {
        error_type: "api_validation",
        api_path: "/products",
      });
      throw error;
    }
  });
}

export async function loadEnvironments(options) {
  const rawEnvironments = await fetchJson("/environments", options);
  let environments;

  try {
    environments = validateEnvironmentsResponse(rawEnvironments);
  } catch (error) {
    console.warn("Malformed environments response:", error, rawEnvironments);
    captureFrontendException(error, {
      error_type: "api_validation",
      api_path: "/environments",
    });
    throw error;
  }

  return applyEnvironments(environments);
}

export function isAbortError(error) {
  return error?.name === "AbortError";
}

function normalizeBaseUrl(value) {
  return (value ?? "").replace(/\/+$/, "");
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
  let timeoutId = null;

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

  timeoutId = window.setTimeout(() => {
    didTimeout = true;
    controller.abort();
  }, requestTimeoutMs);

  return {
    signal: controller.signal,
    timedOut: () => didTimeout,
    cleanup: () => {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }

      externalSignal?.removeEventListener("abort", abortFromExternalSignal);
    },
  };
}
