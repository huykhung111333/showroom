import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { createAccountApi } from "../src/account/accountApi.js";
import { parseAccountRoute } from "../src/account/accountRoutes.js";

describe("parseAccountRoute", () => {
  it("resolves the account entry and authentication routes", () => {
    assert.deepEqual(parseAccountRoute("/account"), { kind: "home" });
    assert.deepEqual(parseAccountRoute("/account/login"), { kind: "login" });
    assert.deepEqual(parseAccountRoute("/account/register"), { kind: "register" });
  });

  it("keeps future account pages explicit and rejects unknown paths", () => {
    assert.deepEqual(parseAccountRoute("/account/profile"), { kind: "profile" });
    assert.deepEqual(parseAccountRoute("/account/security"), { kind: "security" });
    assert.deepEqual(parseAccountRoute("/account/nope"), { kind: "not-found" });
    assert.equal(parseAccountRoute("/accounting"), null);
  });
});

describe("account API", () => {
  it("builds a top-level Google authorization navigation URL without exposing secrets", () => {
    const api = createAccountApi({ baseUrl: "https://api.example" });
    assert.equal(
      api.googleAuthorizationUrl("/account/security"),
      "https://api.example/api/account/auth/google?returnTo=%2Faccount%2Fsecurity",
    );
  });

  it("boots capabilities and session with credentialed requests", async () => {
    const requests = [];
    const responses = [
      jsonResponse({ customerRegistrationEnabled: true, accountProfileEnabled: false }),
      jsonResponse({ user: { id: "customer-1", accountType: "CUSTOMER" }, csrfToken: "csrf-me" }),
    ];
    const api = createAccountApi({
      baseUrl: "https://api.example",
      fetchImpl: async (url, options) => {
        requests.push({ url, options });
        return responses.shift();
      },
    });

    const boot = await api.boot();

    assert.equal(boot.capabilities.customerRegistrationEnabled, true);
    assert.equal(boot.me.user.accountType, "CUSTOMER");
    assert.equal(requests[0].url, "https://api.example/api/account/capabilities");
    assert.equal(requests[1].url, "https://api.example/api/account/auth/me");
    assert.equal(requests.every(({ options }) => options.credentials === "include"), true);
  });

  it("treats an anonymous me response as a safe signed-out boot", async () => {
    const api = createAccountApi({
      baseUrl: "https://api.example",
      fetchImpl: async (url) => url.endsWith("/capabilities")
        ? jsonResponse({ customerRegistrationEnabled: false })
        : jsonResponse({ message: "Unauthorized" }, 401),
    });

    const boot = await api.boot();

    assert.equal(boot.me, null);
    assert.equal(boot.capabilities.customerRegistrationEnabled, false);
  });

  it("echoes the in-memory CSRF token on logout and clears it", async () => {
    const requests = [];
    const api = createAccountApi({
      baseUrl: "https://api.example",
      fetchImpl: async (url, options) => {
        requests.push({ url, options });
        if (url.endsWith("/login")) {
          return jsonResponse({ user: { accountType: "CUSTOMER" }, csrfToken: "csrf-login" });
        }
        return emptyResponse(204);
      },
    });

    await api.login({ email: "person@example.com", password: "correct horse" });
    await api.logout();

    assert.equal(requests[1].options.headers["X-CSRF-Token"], "csrf-login");
    assert.equal(api.getCsrfToken(), null);
  });

  it("keeps only a non-sensitive customer-session hint and clears it on logout", async () => {
    const values = new Map();
    const storage = {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
      removeItem: (key) => values.delete(key),
    };
    const api = createAccountApi({
      baseUrl: "https://api.example",
      storage,
      fetchImpl: async (url) => url.endsWith("/login")
        ? jsonResponse({ user: { accountType: "CUSTOMER" }, csrfToken: "secret-csrf" })
        : emptyResponse(204),
    });

    assert.equal(api.hasCustomerSessionHint(), false);
    await api.login({ email: "person@example.com", password: "correct horse" });
    assert.equal(api.hasCustomerSessionHint(), true);
    assert.deepEqual([...values.values()], ["1"]);
    await api.logout();
    assert.equal(api.hasCustomerSessionHint(), false);
  });

  it("loads public capabilities without probing a customer session when none is expected", async () => {
    const requests = [];
    const api = createAccountApi({
      baseUrl: "https://api.example",
      fetchImpl: async (url, options) => {
        requests.push({ url, options });
        return jsonResponse({ customerRegistrationEnabled: true });
      },
    });
    const boot = await api.boot({ includeSession: false });
    assert.equal(boot.me, null);
    assert.deepEqual(requests.map(({ url }) => url), ["https://api.example/api/account/capabilities"]);
  });

  it("notifies public chrome only when the customer-session hint changes", async () => {
    const values = new Map();
    const events = [];
    const previousDispatch = globalThis.dispatchEvent;
    globalThis.dispatchEvent = (event) => events.push(event.type);
    try {
      const api = createAccountApi({
        baseUrl: "https://api.example",
        storage: { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) },
        fetchImpl: async () => jsonResponse({ user: { accountType: "CUSTOMER" }, csrfToken: "csrf" }),
      });
      await api.login({ email: "person@example.com", password: "correct horse" });
      await api.login({ email: "person@example.com", password: "correct horse" });
      assert.deepEqual(events, ["showroom:customer-session-changed"]);
    } finally {
      globalThis.dispatchEvent = previousDispatch;
    }
  });

  it("keeps an in-memory customer-session hint when browser storage is unavailable", async () => {
    const events = [];
    const previousDispatch = globalThis.dispatchEvent;
    globalThis.dispatchEvent = (event) => events.push(event.type);
    try {
      const api = createAccountApi({
        baseUrl: "https://api.example",
        storage: { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => { throw new Error("blocked"); } },
        fetchImpl: async () => jsonResponse({ user: { accountType: "CUSTOMER" }, csrfToken: "csrf" }),
      });
      await api.login({ email: "person@example.com", password: "correct horse" });
      assert.equal(api.hasCustomerSessionHint(), true);
      assert.deepEqual(events, ["showroom:customer-session-changed"]);
    } finally {
      globalThis.dispatchEvent = previousDispatch;
    }
  });

  it("rejects STAFF payloads returned by the customer auth surface", async () => {
    const api = createAccountApi({
      baseUrl: "https://api.example",
      fetchImpl: async () => jsonResponse({ user: { accountType: "STAFF" }, csrfToken: "csrf" }),
    });

    await assert.rejects(
      api.login({ email: "staff@example.com", password: "correct horse" }),
      /customer account/i,
    );
  });
});

it("keeps the account route in its own lazy boundary without Admin or R3F imports", () => {
  const appRoot = readFileSync(new URL("../src/AppRoot.jsx", import.meta.url), "utf8");
  assert.match(appRoot, /lazy\(\(\) => import\("\.\/account\/AccountApp"\)/);

  for (const file of ["AccountApp.jsx", "AccountAuthPages.jsx", "accountApi.js", "accountRoutes.js"]) {
    const source = readFileSync(new URL(`../src/account/${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /from ["'][^"']*(?:admin|three|viewer|editor)/i, file);
  }
});

it("preserves a protected route, not its nested returnTo query, after session expiry", () => {
  const source = readFileSync(new URL("../src/account/AccountApp.jsx", import.meta.url), "utf8");
  assert.match(source, /const protectedReturnTo = normalizeReturnTo\(window\.location\.pathname\)/);
  assert.match(source, /withReturnTo\("\/account\/login", protectedReturnTo\)/);
});

it("does not probe anonymous sessions on public account auth pages", () => {
  const source = readFileSync(new URL("../src/account/AccountApp.jsx", import.meta.url), "utf8");
  assert.match(source, /accountApi\.boot\(\{ includeSession: needsSessionProbe \}\)/);
  assert.match(source, /route\.kind === "home"/);
  assert.match(source, /accountApi\.hasCustomerSessionHint\(\)/);
});

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

function emptyResponse(status) {
  return {
    ok: true,
    status,
    json: async () => {
      throw new Error("No JSON body");
    },
  };
}
