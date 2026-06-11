import { applyEnvironments } from "../config/environmentConfig";
import {
  validateEnvironmentsResponse,
  validateProductConfigResponse,
  validateProductsResponse,
} from "./responseValidation";

const API_BASE_URL = normalizeBaseUrl(import.meta.env.VITE_API_BASE_URL);
const DEFAULT_REQUEST_TIMEOUT_MS = 15000;

async function fetchJson(path, options = {}) {
  if (!API_BASE_URL) {
    throw new Error(
      "VITE_API_BASE_URL is not configured. Create frontend/.env from .env.example.",
    );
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
      throw timeoutError;
    }

    throw error;
  }

  cleanup();

  if (!response.ok) {
    throw new Error(`Request failed with status ${response.status}`);
  }

  return response.json();
}

export function fetchProductConfig(productId, options) {
  return fetchJson(`/products/${productId}/config`, options).then((product) => {
    try {
      return validateProductConfigResponse(product);
    } catch (error) {
      console.warn("Malformed product config response:", error, product);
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
    throw error;
  }

  applyEnvironments(environments);
}

export function isAbortError(error) {
  return error?.name === "AbortError";
}

function normalizeBaseUrl(value) {
  return (value ?? "").replace(/\/+$/, "");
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
