import * as Sentry from "@sentry/react";

const SENSITIVE_KEY_PATTERN =
  /(?:authorization|cookie|password|secret|token|api[-_]?key|x-admin-api-key)/i;
let monitoringEnabled = false;
const capturedErrors = new WeakSet();

export function initFrontendMonitoring() {
  const dsn = import.meta.env.VITE_SENTRY_DSN?.trim();

  if (!dsn) {
    return false;
  }

  try {
    Sentry.init({
      dsn,
      environment: import.meta.env.VITE_SENTRY_ENVIRONMENT || import.meta.env.MODE,
      release: import.meta.env.VITE_SENTRY_RELEASE || undefined,
      sendDefaultPii: false,
      beforeSend: sanitizeSentryEvent,
      beforeBreadcrumb: sanitizeSentryEvent,
    });
    monitoringEnabled = true;
    return true;
  } catch {
    console.warn("Sentry monitoring initialization failed.");
    return false;
  }
}

export function captureFrontendException(error, context = {}) {
  if (
    !monitoringEnabled ||
    !error ||
    error.name === "AbortError" ||
    (typeof error === "object" && capturedErrors.has(error))
  ) {
    return;
  }

  if (typeof error === "object") {
    capturedErrors.add(error);
  }

  Sentry.withScope((scope) => {
    for (const [key, value] of Object.entries(context)) {
      if (value != null && !SENSITIVE_KEY_PATTERN.test(key)) {
        scope.setTag(key, String(value));
      }
    }
    Sentry.captureException(error);
  });
}

export function captureApiError(error, { method = "GET", path } = {}) {
  captureFrontendException(error, {
    error_type: "api",
    http_method: method,
    api_path: path,
    request_id: error?.requestId,
    http_status: error?.status,
  });
}

export function captureAssetLoadError(error, assetType, context = {}) {
  captureFrontendException(error, {
    error_type: "asset_load",
    asset_type: assetType,
    ...context,
  });
}

export function sanitizeSentryEvent(event) {
  return redactSensitiveValues(event);
}

function redactSensitiveValues(value, seen = new WeakSet()) {
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveValues(item, seen));
  }

  if (!value || typeof value !== "object") {
    return value;
  }

  if (seen.has(value)) {
    return "[Circular]";
  }
  seen.add(value);

  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key,
      SENSITIVE_KEY_PATTERN.test(key)
        ? "[Filtered]"
        : redactSensitiveValues(entry, seen),
    ]),
  );
}
