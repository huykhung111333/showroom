import * as Sentry from "@sentry/node";
import { logger } from "./logger.js";

const SENSITIVE_KEY_PATTERN =
  /(?:authorization|cookie|password|secret|token|api[-_]?key|x-admin-api-key)/i;
let monitoringEnabled = false;

export function initBackendMonitoring() {
  const dsn = process.env.SENTRY_DSN?.trim();

  if (!dsn) {
    return false;
  }

  try {
    Sentry.init({
      dsn,
      environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV,
      release: process.env.SENTRY_RELEASE || undefined,
      sendDefaultPii: false,
      beforeSend: sanitizeSentryEvent,
    });
    monitoringEnabled = true;
    return true;
  } catch {
    logger.warn("Sentry monitoring initialization failed.");
    return false;
  }
}

export function captureBackendException(error, req, status) {
  if (!monitoringEnabled || status < 500) {
    return;
  }

  Sentry.withScope((scope) => {
    scope.setTag("request_id", req.requestId);
    scope.setTag("http.status_code", status);
    scope.setContext("request", {
      id: req.requestId,
      method: req.method,
      path: req.route?.path ?? req.path,
    });
    Sentry.captureException(error);
  });
}

/**
 * For failures outside an HTTP request/response cycle (e.g. a transactional
 * email provider call inside a service function) — captureBackendException
 * needs a req/status pair and only reports 5xx, neither of which applies
 * here. Unconditional capture (still redacted via beforeSend) so a silently
 * broken delivery path doesn't stay invisible.
 */
export function captureBackgroundException(error, tags = {}) {
  if (!monitoringEnabled) return;
  Sentry.withScope((scope) => {
    for (const [key, value] of Object.entries(tags)) scope.setTag(key, value);
    Sentry.captureException(error);
  });
}

export function sanitizeSentryEvent(event) {
  return redactSensitiveValues(event);
}

export async function flushBackendMonitoring(timeoutMs = 2000) {
  if (!monitoringEnabled) {
    return true;
  }

  return Sentry.flush(timeoutMs);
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
