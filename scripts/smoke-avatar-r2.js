#!/usr/bin/env node
import process from "node:process";
import sharp from "sharp";

const baseUrl = required("BACKEND_URL").replace(/\/+$/, "");

class CookieJar {
  #cookies = new Map();

  capture(headers) {
    for (const value of typeof headers.getSetCookie === "function" ? headers.getSetCookie() : []) {
      const [pair] = value.split(";", 1);
      const divider = pair.indexOf("=");
      if (divider > 0) this.#cookies.set(pair.slice(0, divider), pair.slice(divider + 1));
    }
  }

  header() {
    return [...this.#cookies].map(([name, value]) => `${name}=${value}`).join("; ");
  }
}

async function request(jar, path, { method = "GET", json, body, headers = {}, expected = 200 } = {}) {
  const requestHeaders = { Accept: "application/json", ...headers };
  const cookie = jar.header();
  if (cookie) requestHeaders.Cookie = cookie;
  if (json) requestHeaders["Content-Type"] = "application/json";
  const response = await fetch(path.startsWith("http") ? path : `${baseUrl}${path}`, {
    method,
    headers: requestHeaders,
    body: json ? JSON.stringify(json) : body,
    redirect: "manual",
  });
  jar.capture(response.headers);
  if (response.status !== expected) throw new Error(`${method} ${path.startsWith("http") ? "private-avatar-read" : path} returned ${response.status}; expected ${expected}`);
  return response;
}

async function main() {
  const png = await sharp({ create: { width: 2, height: 2, channels: 4, background: "#336699" } }).png().toBuffer();
  const jar = new CookieJar();
  const login = await request(jar, "/api/account/auth/login", {
    method: "POST",
    json: { email: required("CUSTOMER_EMAIL"), password: required("CUSTOMER_PASSWORD"), rememberMe: false },
  });
  const session = await login.json();
  if (session?.user?.accountType !== "CUSTOMER" || typeof session.csrfToken !== "string") throw new Error("customer login did not provide CSRF session");

  const initiated = await request(jar, "/api/profile/avatar-uploads", {
    method: "POST",
    json: { contentType: "image/png", sizeBytes: png.length },
    headers: { "X-CSRF-Token": session.csrfToken },
    expected: 201,
  });
  const upload = await initiated.json();
  if (typeof upload?.uploadUrl !== "string" || !upload.uploadUrl.startsWith("https://")) throw new Error("R2 avatar initiation did not return a direct private upload URL");

  await request(jar, upload.uploadUrl, {
    method: "PUT",
    body: png,
    headers: upload.headers,
    expected: 200,
  });
  const completed = await request(jar, `/api/profile/avatar-uploads/${encodeURIComponent(upload.uploadId)}/complete`, {
    method: "POST",
    headers: { "X-CSRF-Token": session.csrfToken },
  });
  const avatar = await completed.json();
  if (typeof avatar?.avatarUrl !== "string" || !avatar.avatarUrl.startsWith("https://")) throw new Error("R2 avatar completion did not return a private signed read URL");

  const privateRead = await request(jar, avatar.avatarUrl, { headers: { Accept: "image/*" } });
  if (!privateRead.headers.get("content-type")?.startsWith("image/")) throw new Error("private avatar read did not return image content");
  console.log("avatar R2 smoke: direct private upload, signed read, and CUSTOMER CSRF flow OK");
}

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
