import { captureApiError } from "../monitoring";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");
const DEFAULT_TIMEOUT_MS = 15000;

export function fetchPublishedShowrooms(options = {}) {
  return fetchPublicJson("/showrooms", options);
}

export function fetchShowroom(showroomId, previewToken, options = {}) {
  const params = previewToken ? `?preview=${encodeURIComponent(previewToken)}` : "";
  return fetchPublicJson(`/showrooms/${encodeURIComponent(showroomId)}${params}`, options);
}

async function fetchPublicJson(path, options = {}) {
  if (!API_BASE_URL) throw new Error("VITE_API_BASE_URL is not configured.");

  const controller = new AbortController();
  let didTimeout = false;
  const timeoutId = window.setTimeout(() => { didTimeout = true; controller.abort(); }, DEFAULT_TIMEOUT_MS);

  const externalSignal = options.signal;
  const abortFromExternal = () => controller.abort(externalSignal?.reason);
  if (externalSignal?.aborted) { abortFromExternal(); }
  else if (externalSignal) { externalSignal.addEventListener("abort", abortFromExternal, { once: true }); }

  let response;
  try {
    response = await fetch(`${API_BASE_URL}/api${path}`, { signal: controller.signal });
  } catch (error) {
    window.clearTimeout(timeoutId);
    externalSignal?.removeEventListener("abort", abortFromExternal);
    if (didTimeout) {
      const e = new Error(`Request timed out after ${DEFAULT_TIMEOUT_MS}ms`);
      e.name = "TimeoutError";
      captureApiError(e, { path });
      throw e;
    }
    captureApiError(error, { path });
    throw error;
  }

  window.clearTimeout(timeoutId);
  externalSignal?.removeEventListener("abort", abortFromExternal);

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const error = new Error(body?.message ?? `Request failed with status ${response.status}`);
    error.status = response.status;
    captureApiError(error, { path });
    throw error;
  }

  return response.json();
}
