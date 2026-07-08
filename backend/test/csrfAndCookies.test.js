import assert from "node:assert/strict";
import { test } from "node:test";

const [{ buildSessionCookieOptions, cookieSecurityFlags }, { csrfProtection, CSRF_COOKIE_NAME }, { SESSION_COOKIE_NAME }] =
  await Promise.all([
    import("../src/lib/sessionCookie.js"),
    import("../src/lib/csrf.js"),
    import("../src/lib/sessionService.js"),
  ]);

function withEnv(overrides, fn) {
  const saved = {};
  for (const [key, value] of Object.entries(overrides)) {
    saved[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return fn();
  } finally {
    for (const key of Object.keys(overrides)) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}

function fakeReq({ method = "POST", cookies = {}, headers = {} }) {
  return { method, cookies, get: (h) => headers[h.toLowerCase()] };
}

function runCsrf(req) {
  let captured = "pending";
  csrfProtection(req, {}, (err) => {
    captured = err ?? null;
  });
  return captured;
}

test("cookie flags are env-driven: cross-site demo forces None + Secure", () => {
  withEnv({ SESSION_COOKIE_SAMESITE: "none", SESSION_COOKIE_SECURE: "false" }, () => {
    const flags = cookieSecurityFlags();
    assert.equal(flags.sameSite, "none");
    assert.equal(flags.secure, true, "SameSite=None must force Secure");
  });
});

test("cookie flags default to Lax + not secure outside production", () => {
  withEnv({ SESSION_COOKIE_SAMESITE: undefined, SESSION_COOKIE_SECURE: undefined }, () => {
    const options = buildSessionCookieOptions({ maxAgeMs: 1000 });
    assert.equal(options.httpOnly, true);
    assert.equal(options.sameSite, "lax");
    assert.equal(options.secure, false);
    assert.equal(options.maxAge, 1000);
  });
});

test("CSRF is skipped for safe methods and for non-cookie requests", () => {
  assert.equal(runCsrf(fakeReq({ method: "GET", cookies: {} })), null);
  // Unsafe but no session cookie (for example test API-key setup) is not
  // CSRF-exposed.
  assert.equal(runCsrf(fakeReq({ method: "POST", cookies: {} })), null);
});

test("CSRF requires a matching double-submit token for cookie-auth mutations", () => {
  const base = { method: "POST", cookies: { [SESSION_COOKIE_NAME]: "sess" } };

  const missing = runCsrf(fakeReq(base));
  assert.equal(missing?.status, 403);

  const mismatch = runCsrf(
    fakeReq({ ...base, cookies: { ...base.cookies, [CSRF_COOKIE_NAME]: "a" }, headers: { "x-csrf-token": "b" } }),
  );
  assert.equal(mismatch?.status, 403);

  const ok = runCsrf(
    fakeReq({ ...base, cookies: { ...base.cookies, [CSRF_COOKIE_NAME]: "match" }, headers: { "x-csrf-token": "match" } }),
  );
  assert.equal(ok, null);
});
