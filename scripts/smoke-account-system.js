#!/usr/bin/env node
import process from "node:process";

const baseUrl = required("BACKEND_URL").replace(/\/+$/, "");
const capabilitiesOnly = process.argv.includes("--capabilities-only");

async function smokeCustomer(flags) {
  const jar = new CookieJar();
  const login = await request(jar, "/api/account/auth/login", {
    method: "POST",
    json: { email: required("CUSTOMER_EMAIL"), password: required("CUSTOMER_PASSWORD"), rememberMe: false },
    expected: 200,
  });
  assertAccountType(login, "CUSTOMER");
  const me = await request(jar, "/api/account/auth/me");
  if (flags.accountProfileEnabled) {
    await request(jar, "/api/profile");
    await request(jar, "/api/profile/sessions?limit=1&offset=0");
  }
  if (flags.accountLibraryEnabled) await request(jar, "/api/account/favorites?limit=1&offset=0");
  if (flags.accountHistoryEnabled) await request(jar, "/api/account/recently-viewed?limit=1&offset=0");
  await request(jar, "/api/account/auth/logout", { method: "POST", csrf: me.csrfToken, expected: 204 });
  console.log("account smoke: CUSTOMER ownership routes OK");
}

async function smokeStaff(flags) {
  const jar = new CookieJar();
  const login = await request(jar, "/api/admin/auth/login", {
    method: "POST",
    json: { emailOrUsername: requiredAny(["STAFF_USERNAME", "ADMIN_USERNAME"]), password: requiredAny(["STAFF_PASSWORD", "ADMIN_PASSWORD"]), rememberMe: false },
    expected: 200,
  });
  assertAccountType(login, "STAFF");
  const me = await request(jar, "/api/admin/auth/me");
  if (flags.accountProfileEnabled) {
    await request(jar, "/api/profile", { expected: 403 });
    await request(jar, "/api/profile/sessions?limit=1&offset=0", { expected: 403 });
  }
  await request(jar, "/api/admin/auth/logout", { method: "POST", csrf: me.csrfToken, expected: 200 });
  console.log("account smoke: STAFF is isolated from CUSTOMER profile routes");
}

async function publicRequest(path) {
  const response = await fetch(`${baseUrl}${path}`, { headers: { Accept: "application/json" } });
  return readExpected(response, path, 200);
}

async function request(jar, path, { method = "GET", json, csrf, expected = 200 } = {}) {
  const headers = { Accept: "application/json" };
  const cookie = jar.header();
  if (cookie) headers.Cookie = cookie;
  if (json) headers["Content-Type"] = "application/json";
  if (csrf) headers["X-CSRF-Token"] = csrf;
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: json ? JSON.stringify(json) : undefined,
    redirect: "manual",
  });
  jar.capture(response.headers);
  return readExpected(response, path, expected);
}

async function readExpected(response, path, expected) {
  const text = await response.text();
  if (response.status !== expected) throw new Error(`${path} returned ${response.status}; expected ${expected}`);
  if (!text) return null;
  try { return JSON.parse(text); } catch { throw new Error(`${path} returned a non-JSON response`); }
}

class CookieJar {
  #cookies = new Map();

  capture(headers) {
    const values = typeof headers.getSetCookie === "function" ? headers.getSetCookie() : [];
    for (const value of values) {
      const [pair] = value.split(";", 1);
      const separator = pair.indexOf("=");
      if (separator < 1) continue;
      const name = pair.slice(0, separator);
      const content = pair.slice(separator + 1);
      if (!content || /max-age=0/i.test(value)) this.#cookies.delete(name);
      else this.#cookies.set(name, content);
    }
  }

  header() {
    return [...this.#cookies].map(([name, value]) => `${name}=${value}`).join("; ");
  }
}

function assertCapabilities(value) {
  const keys = [
    "customerRegistrationEnabled",
    "customerGoogleAuthEnabled",
    "customerCommunityEnabled",
    "accountProfileEnabled",
    "profileAvatarEnabled",
    "accountLibraryEnabled",
    "accountHistoryEnabled",
  ];
  if (!value || Object.keys(value).sort().join(",") !== [...keys].sort().join(",") || keys.some((key) => typeof value[key] !== "boolean")) {
    throw new Error("capabilities response does not match the locked boolean contract");
  }
}

function assertAccountType(payload, expected) {
  if (payload?.user?.accountType !== expected || typeof payload?.csrfToken !== "string" || payload.csrfToken.length < 16) {
    throw new Error(`${expected} login did not return the expected account type and CSRF token`);
  }
}

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function requiredAny(names) {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  throw new Error(`${names.join(" or ")} is required`);
}

async function main() {
  const capabilities = await publicRequest("/api/account/capabilities");
  assertCapabilities(capabilities);
  console.log("account smoke: capabilities OK");

  if (capabilitiesOnly) {
    console.log("account smoke: credentialed checks explicitly skipped");
    return;
  }

  await smokeCustomer(capabilities);
  await smokeStaff(capabilities);
  console.log("account smoke: CUSTOMER and STAFF cookie/CSRF checks OK");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
