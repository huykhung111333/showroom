import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const vercelConfig = JSON.parse(
  await readFile(new URL("../vercel.json", import.meta.url), "utf8"),
);

function headersForEveryRoute() {
  const rule = vercelConfig.headers?.find(({ source }) => source === "/(.*)");
  assert.ok(rule, "vercel.json must define a header rule for every frontend route");

  return new Map(
    rule.headers.map(({ key, value }) => [key.toLowerCase(), value]),
  );
}

test("every frontend route denies framing with CSP and the legacy fallback", () => {
  const headers = headersForEveryRoute();
  const csp = headers.get("content-security-policy");

  assert.ok(csp, "Content-Security-Policy header is required");
  assert.ok(
    csp
      .split(";")
      .map((directive) => directive.trim())
      .includes("frame-ancestors 'none'"),
    "CSP must contain the exact frame-ancestors 'none' directive",
  );
  assert.equal(headers.get("x-frame-options"), "DENY");
});

test("every frontend route applies the approved baseline security headers", () => {
  const headers = headersForEveryRoute();

  assert.equal(headers.get("x-content-type-options"), "nosniff");
  assert.equal(
    headers.get("referrer-policy"),
    "strict-origin-when-cross-origin",
  );
  assert.equal(
    headers.get("permissions-policy"),
    "camera=(), microphone=(), geolocation=(), payment=(), usb=(), magnetometer=(), gyroscope=(), accelerometer=(), interest-cohort=(), fullscreen=(self), clipboard-write=(self)",
  );
  assert.equal(
    headers.has("strict-transport-security"),
    false,
    "application config must not override provider-managed HSTS",
  );
});

test("embedded GLB textures may be fetched from generated blob URLs", () => {
  const csp = headersForEveryRoute().get("content-security-policy");
  const connectSrc = csp
    ?.split(";")
    .map((directive) => directive.trim())
    .find((directive) => directive.startsWith("connect-src "));

  assert.ok(connectSrc, "CSP must define connect-src");
  assert.ok(
    connectSrc.split(/\s+/).includes("blob:"),
    "connect-src must allow blob: because GLTFLoader fetches embedded textures through generated blob URLs",
  );
});

test("production Admin may upload directly to the presigned R2 bucket origin", () => {
  const csp = headersForEveryRoute().get("content-security-policy");
  const connectSrc = csp
    ?.split(";")
    .map((directive) => directive.trim())
    .find((directive) => directive.startsWith("connect-src "));

  assert.ok(connectSrc, "CSP must define connect-src");
  assert.ok(
    connectSrc.split(/\s+/).includes(
      "https://showroom-production-assets.a5f8cccbc0d7b5533b5ae7075ab2f2d1.r2.cloudflarestorage.com",
    ),
    "connect-src must allow the exact production R2 origin used by presigned PUT uploads",
  );
});

test("Three.js decoders may compile WebAssembly without enabling general eval", () => {
  const csp = headersForEveryRoute().get("content-security-policy");
  const scriptSrc = csp
    ?.split(";")
    .map((directive) => directive.trim())
    .find((directive) => directive.startsWith("script-src "));

  assert.ok(scriptSrc, "CSP must define script-src");
  const sources = scriptSrc.split(/\s+/);
  assert.ok(
    sources.includes("'wasm-unsafe-eval'"),
    "script-src must allow WebAssembly compilation for Three.js decoders",
  );
  assert.equal(
    sources.includes("'unsafe-eval'"),
    false,
    "script-src must not enable general JavaScript eval",
  );
});

test("production monitoring allows the configured Sentry EU ingest origin without enabling Vercel Feedback", () => {
  const csp = headersForEveryRoute().get("content-security-policy");
  const directives = csp
    .split(";")
    .map((directive) => directive.trim());
  const connectSrc = directives.find((directive) => directive.startsWith("connect-src "));
  const scriptSrc = directives.find((directive) => directive.startsWith("script-src "));

  assert.ok(
    connectSrc.split(/\s+/).includes("https://*.ingest.de.sentry.io"),
    "connect-src must allow the Sentry EU ingest host used in production",
  );
  assert.equal(
    scriptSrc.split(/\s+/).includes("https://vercel.live"),
    false,
    "Vercel Feedback must remain blocked by the production script policy",
  );
});
