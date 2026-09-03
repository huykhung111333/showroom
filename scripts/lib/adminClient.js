/**
 * adminClient — shared session auth helper for automation scripts.
 *
 * Scripts call createAdminClient() once, then use the returned adminFetch() for
 * all admin API calls. The helper logs in lazily on the first request, keeps
 * the session/CSRF cookies for the process lifetime, and retries once
 * automatically on 401.
 *
 * Required env vars (read by callers, passed to createAdminClient):
 *   ADMIN_USERNAME  — admin account username
 *   ADMIN_PASSWORD  — admin account password
 */

/**
 * @param {{ apiBase: string, username: string, password: string, fetchImpl?: typeof fetch }} opts
 * @returns {{ adminFetch(path: string, options?: RequestInit): Promise<{ status: number, ok: boolean, body: unknown, requestId: string|null }> }}
 */
export function createAdminClient({ apiBase, username, password, fetchImpl = globalThis.fetch }) {
  const base = apiBase.replace(/\/+$/, "");
  const requestTimeoutMs = 20_000;
  const cookieJar = new Map();
  let csrfToken = null;
  let loggedIn = false;

  async function login() {
    const res = await fetchImpl(`${base}/api/admin/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ emailOrUsername: username, password }),
      signal: AbortSignal.timeout(requestTimeoutMs),
    });
    storeSetCookies(res.headers);
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Admin login failed (${res.status}): ${text}`);
    }
    const body = await res.json();
    if (!body?.csrfToken) throw new Error("Admin login response missing csrfToken");
    csrfToken = body.csrfToken;
    loggedIn = true;
  }

  async function doFetch(path, options = {}) {
    const method = String(options.method ?? "GET").toUpperCase();
    const headers = {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
      ...(cookieHeader() ? { Cookie: cookieHeader() } : {}),
      ...(isUnsafe(method) && csrfToken ? { "X-CSRF-Token": csrfToken } : {}),
    };
    const res = await fetchImpl(`${base}${path}`, {
      ...options,
      headers,
      signal: options.signal ?? AbortSignal.timeout(requestTimeoutMs),
    });
    storeSetCookies(res.headers);
    const body = res.status === 204 ? null : await res.json().catch(() => null);
    // Some endpoints (e.g. /me) re-arm the CSRF cookie on every call. Track
    // whatever token the response carries so the next unsafe request matches
    // the cookie Render/Express just set, instead of replaying the stale
    // token captured at login.
    if (body?.csrfToken) csrfToken = body.csrfToken;
    return { status: res.status, ok: res.ok, body, requestId: res.headers.get("x-request-id") };
  }

  async function adminFetch(path, options = {}) {
    if (!loggedIn) await login();
    const result = await doFetch(path, options);
    if (result.status === 401) {
      loggedIn = false;
      cookieJar.clear();
      csrfToken = null;
      await login();
      return doFetch(path, options);
    }
    return result;
  }

  function storeSetCookies(headers) {
    const rawCookies = typeof headers.getSetCookie === "function"
      ? headers.getSetCookie()
      : splitSetCookieHeader(headers.get("set-cookie"));
    for (const rawCookie of rawCookies) {
      const pair = rawCookie.split(";", 1)[0];
      const index = pair.indexOf("=");
      if (index <= 0) continue;
      cookieJar.set(pair.slice(0, index), pair.slice(index + 1));
    }
  }

  function cookieHeader() {
    return Array.from(cookieJar.entries()).map(([name, value]) => `${name}=${value}`).join("; ");
  }

  return { adminFetch };
}

function isUnsafe(method) {
  return ["POST", "PUT", "PATCH", "DELETE"].includes(method);
}

function splitSetCookieHeader(value) {
  if (!value) return [];
  return value.split(/,(?=\s*[^;,=\s]+=[^;,]+)/g).map((item) => item.trim()).filter(Boolean);
}
