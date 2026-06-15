/**
 * adminClient — shared JWT auth helper for automation scripts.
 *
 * Replaces the old x-admin-api-key pattern. Scripts call createAdminClient()
 * once, then use the returned adminFetch() for all admin API calls. The helper
 * logs in lazily on the first request, caches the token for the process
 * lifetime, and retries once automatically on 401.
 *
 * Required env vars (read by callers, passed to createAdminClient):
 *   ADMIN_USERNAME  — admin account username
 *   ADMIN_PASSWORD  — admin account password
 */

/**
 * @param {{ apiBase: string, username: string, password: string }} opts
 * @returns {{ adminFetch(path: string, options?: RequestInit): Promise<{ status: number, ok: boolean, body: unknown, requestId: string|null }> }}
 */
export function createAdminClient({ apiBase, username, password }) {
  let cachedToken = null;

  async function login() {
    const res = await fetch(`${apiBase}/api/admin/auth`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Admin login failed (${res.status}): ${text}`);
    }
    const { token } = await res.json();
    if (!token) throw new Error("Admin login response missing token");
    cachedToken = token;
    return token;
  }

  async function doFetch(path, options = {}, token) {
    const res = await fetch(`${apiBase}${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...options.headers,
        authorization: `Bearer ${token}`,
      },
    });
    const body = res.status === 204 ? null : await res.json().catch(() => null);
    return { status: res.status, ok: res.ok, body, requestId: res.headers.get("x-request-id") };
  }

  async function adminFetch(path, options = {}) {
    const token = cachedToken ?? (await login());
    const result = await doFetch(path, options, token);
    if (result.status === 401) {
      // Token may have expired mid-run — refresh once
      cachedToken = null;
      const freshToken = await login();
      return doFetch(path, options, freshToken);
    }
    return result;
  }

  return { adminFetch };
}
