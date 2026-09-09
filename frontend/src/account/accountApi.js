const DEFAULT_REQUEST_TIMEOUT_MS = 15000;
const CUSTOMER_SESSION_HINT_KEY = "showroom.customerSession";
export const CUSTOMER_SESSION_CHANGED_EVENT = "showroom:customer-session-changed";

export class AccountApiError extends Error {
  constructor(message, { status, details, requestId } = {}) {
    super(message);
    this.name = "AccountApiError";
    this.status = status;
    this.details = details;
    this.requestId = requestId;
  }
}

export function createAccountApi({
  baseUrl = (import.meta.env?.VITE_API_BASE_URL ?? "").replace(/\/+$/, ""),
  fetchImpl = globalThis.fetch?.bind(globalThis),
  storage = globalThis.localStorage,
} = {}) {
  let csrfToken = null;
  let customerSessionHint = false;

  async function request(path, options = {}) {
    if (!baseUrl) throw new AccountApiError("VITE_API_BASE_URL is not configured.");
    if (!fetchImpl) throw new AccountApiError("Fetch is not available.");

    const method = options.method ?? "GET";
    const headers = {};
    if (options.body) headers["Content-Type"] = "application/json";
    if (!new Set(["GET", "HEAD", "OPTIONS"]).has(method) && csrfToken) {
      headers["X-CSRF-Token"] = csrfToken;
    }

    const controller = new AbortController();
    let timedOut = false;
    const abortFromCaller = () => controller.abort(options.signal?.reason);
    if (options.signal?.aborted) abortFromCaller();
    else options.signal?.addEventListener("abort", abortFromCaller, { once: true });
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS);

    let response;
    try {
      response = await fetchImpl(`${baseUrl}/api${path}`, {
        method,
        body: options.body,
        headers,
        credentials: "include",
        signal: controller.signal,
      });
    } catch (error) {
      if (timedOut) {
        const timeoutError = new AccountApiError("Request timed out.");
        timeoutError.name = "TimeoutError";
        throw timeoutError;
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
      options.signal?.removeEventListener("abort", abortFromCaller);
    }

    if (!response.ok) {
      const body = await readJson(response);
      throw new AccountApiError(body?.message ?? `Request failed with status ${response.status}`, {
        status: response.status,
        details: body?.details,
        requestId: body?.requestId,
      });
    }
    if (response.status === 204) return null;
    return readJson(response);
  }

  function rememberCustomer(payload) {
    if (payload?.user?.accountType !== "CUSTOMER") {
      csrfToken = null;
      throw new AccountApiError("The customer account endpoint returned an invalid customer account.");
    }
    csrfToken = payload.csrfToken ?? csrfToken;
    setCustomerSessionHint(true);
    return payload;
  }

  function setCustomerSessionHint(active) {
    let wasActive = customerSessionHint;
    try {
      wasActive = storage?.getItem(CUSTOMER_SESSION_HINT_KEY) === "1";
      if (wasActive !== active && active) storage?.setItem(CUSTOMER_SESSION_HINT_KEY, "1");
      else if (wasActive !== active) storage?.removeItem(CUSTOMER_SESSION_HINT_KEY);
    } catch {
      // Storage may be unavailable in private browsing; backend auth remains authoritative.
    }
    customerSessionHint = active;
    if (wasActive !== active) globalThis.dispatchEvent?.(new Event(CUSTOMER_SESSION_CHANGED_EVENT));
  }

  function hasCustomerSessionHint() {
    try {
      return storage?.getItem(CUSTOMER_SESSION_HINT_KEY) === "1" || customerSessionHint;
    } catch {
      return customerSessionHint;
    }
  }

  async function fetchMe() {
    try {
      const payload = await request("/account/auth/me");
      return rememberCustomer(payload);
    } catch (error) {
      if (error?.status === 401) {
        csrfToken = null;
        setCustomerSessionHint(false);
        return null;
      }
      throw error;
    }
  }

  return {
    async boot({ includeSession = true } = {}) {
      const capabilities = await request("/account/capabilities");
      const me = includeSession ? await fetchMe() : null;
      return { capabilities, me };
    },
    loadCapabilities: () => request("/account/capabilities"),
    fetchMe,
    login: async (payload) => rememberCustomer(await request("/account/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    })),
    googleAuthorizationUrl(returnTo = "/account") {
      if (!baseUrl) throw new AccountApiError("VITE_API_BASE_URL is not configured.");
      const url = new URL(`${baseUrl}/api/account/auth/google`);
      url.searchParams.set("returnTo", returnTo);
      return url.toString();
    },
    // Registration never authenticates the caller (ACC-002 — see
    // accountAuthRoutes.js): it always returns the same generic
    // { message } whether the email was new or already registered, and
    // never sets a session cookie, so there is nothing here to "remember".
    register: (payload) => request("/account/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
    verifyEmail: (token) => request("/account/auth/verify-email", {
      method: "POST",
      body: JSON.stringify({ token }),
    }),
    resendVerification: (email, returnTo) => request("/account/auth/resend-verification", {
      method: "POST",
      body: JSON.stringify({ email, returnTo }),
    }),
    forgotPassword: (email, returnTo) => request("/account/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email, returnTo }),
    }),
    resetPassword: (token, newPassword) => request("/account/auth/reset-password", {
      method: "POST",
      body: JSON.stringify({ token, newPassword }),
    }),
    async logout() {
      try {
        await request("/account/auth/logout", { method: "POST" });
      } finally {
        csrfToken = null;
        setCustomerSessionHint(false);
      }
    },
    getCsrfToken: () => csrfToken,
    hasCustomerSessionHint,
  };
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export const accountApi = createAccountApi();
