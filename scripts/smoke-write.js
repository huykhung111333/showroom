#!/usr/bin/env node

/**
 * Staging write smoke is intentionally fail-closed.
 *
 * The former implementation used the legacy provisional-Asset upload API and
 * depended on the now-disabled Admin hard-delete endpoint for cleanup. Running
 * it could leave both an Asset row and R2 object behind. A replacement must use
 * AssetUploadSession and the approved manifest/journal/quarantine cleanup
 * executor, and must require a dedicated staging Worker URL.
 */

const targetEnvironment = process.env.TARGET_ENVIRONMENT ?? "";
const backendUrl = process.env.BACKEND_URL ?? "";
const workerUrl = process.env.WORKER_URL ?? "";

if (!process.argv.includes("--allow-staging-write")) {
  fail("Staging write lifecycle requires --allow-staging-write.");
}
if (targetEnvironment !== "staging") {
  fail("TARGET_ENVIRONMENT must be exactly staging.");
}
assertSafeStagingOrigin(backendUrl, "BACKEND_URL");
assertSafeStagingOrigin(workerUrl, "WORKER_URL");

fail(
  "STAGING_WRITE_SMOKE_BLOCKED: the legacy smoke cannot clean up safely; "
  + "enable only the AssetUploadSession + approved cleanup-executor replacement.",
);

function assertSafeStagingOrigin(value, name) {
  let url;
  try {
    url = new URL(value);
  } catch {
    fail(`${name} must be a valid staging HTTP(S) origin.`);
  }
  if (!["http:", "https:"].includes(url.protocol)
    || url.username || url.password || url.pathname !== "/" || url.search || url.hash
    || /production|(^|[.-])prod([.-]|$)|showroom-api-gzdy\.onrender\.com/i.test(url.hostname)) {
    fail(`${name} must be a non-production staging origin without path, credentials, query, or fragment.`);
  }
}

function fail(message) {
  console.error(`ERROR: ${message}`);
  process.exit(1);
}
