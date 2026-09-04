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

const PRODUCT3D_EVENTS = new Set([
  "product3d.asset_load",
  "product3d.scene_prepare",
  "product3d.camera_motion",
  "product3d.quality_tier",
  "product3d.frame_time",
]);
const PRODUCT3D_ATTRIBUTE_KEYS = new Set([
  "asset_key", "capability_bucket", "generation", "kind", "reason", "request_id", "result", "retry_count", "tier",
]);

/**
 * Whitelists product3d event attributes and opaques any identifier-shaped
 * key (generation strings currently embed raw model/HDR public URLs) so a
 * recorded event can never leak a real asset URL or an unlisted field.
 */
export function sanitizeProduct3dAttributes(attributes = {}) {
  return Object.fromEntries(
    Object.entries(attributes)
      .filter(([key, entry]) => PRODUCT3D_ATTRIBUTE_KEYS.has(key) && entry != null)
      .map(([key, entry]) => [key, ["asset_key", "generation", "request_id"].includes(key)
        ? opaqueAssetKey(entry)
        : String(entry).slice(0, 120)]),
  );
}

export function recordProduct3dEvent(name, attributes = {}, value = null) {
  if (!PRODUCT3D_EVENTS.has(name)) return false;
  const safeAttributes = sanitizeProduct3dAttributes(attributes);
  if (import.meta.env?.DEV) console.debug(`[product3d] ${name}`, safeAttributes, value);
  if (!monitoringEnabled) return true;
  Sentry.addBreadcrumb({ category: "product3d", message: name, data: safeAttributes, level: "info" });
  if (Number.isFinite(value)) {
    Sentry.metrics.distribution(name, value, { unit: "millisecond", attributes: safeAttributes });
  }
  return true;
}

const SHOWROOM3D_EVENTS = new Set([
  "showroom3d.asset_selection",
  "showroom3d.post_processing",
  "showroom3d.raycast",
  "showroom3d.renderer_memory",
  "showroom3d.scene_prepare",
  "showroom3d.renderer_unavailable",
  "showroom3d.renderer_tier",
  "showroom3d.streaming",
  "showroom3d.frame_time",
]);
const SHOWROOM3D_ATTRIBUTE_KEYS = new Set([
  "bucket", "generation", "metric", "reason", "result", "stage", "tier",
]);

export function sanitizeShowroom3dAttributes(attributes = {}) {
  return Object.fromEntries(
    Object.entries(attributes)
      .filter(([key, value]) => SHOWROOM3D_ATTRIBUTE_KEYS.has(key) && value != null)
      .map(([key, value]) => [key, key === "generation"
        ? opaqueAssetKey(value)
        : String(value).slice(0, 64)]),
  );
}

// Editor funnel events intentionally use only closed-vocabulary attributes.
// In particular, they never contain showroom IDs, asset names/keys, URLs,
// validation messages, or user-entered labels.
const SHOWROOM_EDITOR_EVENTS = new Set([
  "showroom_editor.opened",
  "showroom_editor.ready",
  "showroom_editor.first_asset_placed",
  "showroom_editor.preview_entered",
  "showroom_editor.validation",
  "showroom_editor.publish",
  "showroom_editor.recovery",
  "showroom_editor.task_duration",
]);
const SHOWROOM_EDITOR_ATTRIBUTE_KEYS = new Set(["action", "reason", "result", "source"]);

export function sanitizeShowroomEditorAttributes(attributes = {}) {
  return Object.fromEntries(
    Object.entries(attributes)
      .filter(([key, value]) => SHOWROOM_EDITOR_ATTRIBUTE_KEYS.has(key) && value != null)
      .map(([key, value]) => [key, String(value).slice(0, 64)]),
  );
}

export function recordShowroomEditorEvent(name, attributes = {}, value = null) {
  if (!SHOWROOM_EDITOR_EVENTS.has(name)) return false;
  const safeAttributes = sanitizeShowroomEditorAttributes(attributes);
  if (import.meta.env?.DEV) console.debug(`[showroom_editor] ${name}`, safeAttributes, value);
  if (!monitoringEnabled) return true;
  try {
    Sentry.addBreadcrumb({ category: "showroom_editor", message: name, data: safeAttributes, level: "info" });
    if (Number.isFinite(value)) {
      Sentry.metrics.distribution(name, value, { unit: "millisecond", attributes: safeAttributes });
    }
  } catch {
    // Observability must never make authoring fail, including when a provider
    // SDK is partially initialized or rejects an event at runtime.
  }
  return true;
}

export function recordShowroom3dEvent(name, attributes = {}, value = null) {
  if (!SHOWROOM3D_EVENTS.has(name)) return false;
  const safeAttributes = sanitizeShowroom3dAttributes(attributes);
  if (import.meta.env?.DEV) console.debug(`[showroom3d] ${name}`, safeAttributes, value);
  if (!monitoringEnabled) return true;
  Sentry.addBreadcrumb({ category: "showroom3d", message: name, data: safeAttributes, level: "info" });
  if (Number.isFinite(value)) {
    Sentry.metrics.distribution(name, value, { unit: "millisecond", attributes: safeAttributes });
  }
  return true;
}

/**
 * Observe GLB and HDR resource load times via PerformanceObserver.
 * Emits console.debug lines in development; sends metrics to Sentry when enabled.
 * Returns the observer instance so the caller can disconnect it if needed.
 */
export function initLoadTimingObserver() {
  if (typeof window === "undefined" || !("PerformanceObserver" in window)) {
    return null;
  }

  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      const pathname = new URL(entry.name, window.location.href).pathname;
      const filename = pathname.split("/").pop();
      const lowerFilename = filename.toLowerCase();
      const isGlb = lowerFilename.endsWith(".glb");
      const isHdr = lowerFilename.endsWith(".hdr");
      if (!isGlb && !isHdr) continue;

      const type = isGlb ? "GLB" : "HDR";
      const durationMs = Math.round(entry.duration);
      const transferKb =
        entry.transferSize > 0 ? Math.round(entry.transferSize / 1024) : null;

      if (import.meta.env?.DEV) {
        const sizeLabel = transferKb !== null ? `, ${transferKb} KB transferred` : "";
        console.debug(`[perf] ${type} loaded: ${durationMs} ms${sizeLabel} — ${filename}`);
      }

      recordProduct3dEvent("product3d.asset_load", {
        asset_key: pathname,
        kind: type.toLowerCase(),
        result: "loaded",
      }, durationMs);

    }
  });

  try {
    observer.observe({ entryTypes: ["resource"] });
  } catch {
    return null;
  }

  return observer;
}

function opaqueAssetKey(value) {
  let hash = 2166136261;
  for (const character of String(value)) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return `a${(hash >>> 0).toString(16)}`;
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
