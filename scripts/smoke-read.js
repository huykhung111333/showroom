#!/usr/bin/env node
/**
 * smoke-read.js — Read-only production smoke test.
 *
 * Validates health, product/environment consistency, canonical asset Range reads,
 * and Worker private-prefix blocking. Does NOT mutate any data.
 *
 * Required env:
 *   BACKEND_URL    — backend API origin (e.g. https://showroom-api-gzdy.onrender.com)
 *
 * Optional env:
 *   WORKER_URL      — Worker origin for asset reads and private-prefix checks
 *   ADMIN_USERNAME  — enables admin-only checks (READY-asset list, Range reads)
 *   ADMIN_PASSWORD  — required when ADMIN_USERNAME is set
 *
 * Exit code 0 = all checks passed (or skipped).
 * Exit code 1 = at least one check failed.
 */

import { createAdminClient } from "./lib/adminClient.js";
import { getAssetItems } from "./lib/assetResponse.js";
import { getEnvironmentItems } from "./lib/environmentResponse.js";

const BACKEND_URL = (process.env.BACKEND_URL ?? "").replace(/\/+$/, "");
const WORKER_URL = (process.env.WORKER_URL ?? "").replace(/\/+$/, "");
const ADMIN_USERNAME = process.env.ADMIN_USERNAME ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
const hasAdminCreds = Boolean(ADMIN_USERNAME && ADMIN_PASSWORD);
// Release/production smoke sets this so a MISSING admin credential is a failure,
// not a silent skip — the pipeline must not go green having exercised only the
// public surface. Fork/branch runs without the secret leave it unset and still
// skip transparently.
const REQUIRE_ADMIN = process.env.SMOKE_REQUIRE_ADMIN === "1" || process.argv.includes("--require-admin");
const REQUEST_TIMEOUT_MS = 20_000;
const HEALTH_RETRY_ATTEMPTS = 12;
const HEALTH_RETRY_DELAY_MS = 10_000;
const { adminFetch } = hasAdminCreds
  ? createAdminClient({ apiBase: BACKEND_URL, username: ADMIN_USERNAME, password: ADMIN_PASSWORD })
  : { adminFetch: null };

let passed = 0;
let failed = 0;
let skipped = 0;

function ok(label) {
  console.log(`  ok    ${label}`);
  passed++;
}

function fail(label, detail = "") {
  console.error(`  FAIL  ${label}${detail ? ` — ${detail}` : ""}`);
  failed++;
}

function skip(label, reason) {
  console.log(`  skip  ${label} (${reason})`);
  skipped++;
}

async function get(url, headers = {}) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  const body = res.headers.get("content-type")?.includes("json")
    ? await res.json().catch(() => null)
    : await res.text().catch(() => null);
  return { status: res.status, headers: res.headers, body };
}

async function getHealthWithRetry(url) {
  let lastResponse = null;
  let lastError = null;
  for (let attempt = 1; attempt <= HEALTH_RETRY_ATTEMPTS; attempt += 1) {
    try {
      const response = await get(url);
      if (response.status === 200) return response;
      lastResponse = response;
    } catch (error) {
      lastError = error;
    }
    if (attempt < HEALTH_RETRY_ATTEMPTS) {
      await new Promise((resolve) => setTimeout(resolve, HEALTH_RETRY_DELAY_MS));
    }
  }
  if (lastResponse) return lastResponse;
  throw lastError ?? new Error("health request failed");
}

// ── 1. Health ────────────────────────────────────────────────────────────────

async function checkHealth() {
  console.log("\n[health]");
  let res;
  try {
    res = await getHealthWithRetry(`${BACKEND_URL}/api/health`);
  } catch (err) {
    fail("GET /api/health reachable", err.message);
    return false;
  }

  if (res.status !== 200) {
    fail("GET /api/health → 200", `got ${res.status}`);
    return false;
  }
  ok("GET /api/health → 200");

  const b = res.body;
  if (!b?.success) {
    fail("health success:true", JSON.stringify(b?.checks));
    return false;
  }
  ok("health success:true");

  const dbStatus = b.checks?.database?.status;
  dbStatus === "ok" ? ok("database status:ok") : fail("database status:ok", dbStatus);

  const storageStatus = b.checks?.storage?.status;
  const provider = b.checks?.storage?.provider ?? "unknown";
  storageStatus === "ok"
    ? ok(`storage status:ok  provider:${provider}`)
    : fail("storage status:ok", storageStatus);

  return dbStatus === "ok" && storageStatus === "ok";
}

// ── 2. Products ──────────────────────────────────────────────────────────────

async function checkProducts() {
  console.log("\n[products]");
  const res = await get(`${BACKEND_URL}/api/products`);

  if (res.status !== 200) { fail("GET /api/products → 200", `got ${res.status}`); return []; }
  ok("GET /api/products → 200");

  const items = res.body?.data;
  if (!Array.isArray(items)) { fail("response uses catalog envelope", typeof items); return []; }
  if (items.length === 0) { fail("at least one product returned", "0 items"); return []; }
  ok(`product count: ${items.length}`);

  const nonPublished = items.filter((p) => p.status !== "PUBLISHED");
  nonPublished.length === 0
    ? ok("all public products PUBLISHED")
    : fail("all public products PUBLISHED", `non-published: ${nonPublished.map((p) => p.id).join(", ")}`);

  return items;
}

// ── 3. Environments ──────────────────────────────────────────────────────────

async function checkEnvironments() {
  console.log("\n[environments]");
  if (!hasAdminCreds) { skip("environment catalog", "ADMIN_USERNAME not set"); return; }
  const res = await adminFetch("/api/admin/environments");

  if (res.status !== 200) { fail("GET /api/admin/environments → 200", `got ${res.status}`); return; }
  ok("GET /api/admin/environments → 200");

  const items = getEnvironmentItems(res.body);
  if (!Array.isArray(items)) { fail("environment response has an items array", typeof res.body); return; }
  ok(`environment count: ${items.length}`);

  const defaults = items.filter((e) => e.isDefault);
  defaults.length === 1
    ? ok(`exactly one default environment (id: ${defaults[0].id})`)
    : fail("exactly one default environment", `found ${defaults.length}`);
}

// ── 4. Admin: READY assets ───────────────────────────────────────────────────

async function loadReadyAssets() {
  if (!hasAdminCreds) return null;
  console.log("\n[admin-assets]");

  const res = await adminFetch("/api/admin/assets?status=READY&limit=50");

  if (res.status !== 200) { fail("GET /api/admin/assets?status=READY → 200", `got ${res.status}`); return null; }

  const items = getAssetItems(res.body);
  if (!Array.isArray(items)) { fail("admin assets response is array", typeof items); return null; }

  const models = items.filter((a) => a.kind === "MODEL");
  const hdrs   = items.filter((a) => a.kind === "HDR");
  ok(`READY assets: total ${items.length}  MODEL ${models.length}  HDR ${hdrs.length}`);

  if (models.length === 0) fail("at least one READY MODEL asset", "0 found");
  else ok(`MODEL assets READY: ${models.length}`);

  if (hdrs.length === 0) fail("at least one READY HDR asset", "0 found");
  else ok(`HDR assets READY: ${hdrs.length}`);

  return items;
}

async function checkAuditEvents() {
  console.log("\n[admin-audit-events]");
  if (!hasAdminCreds) { skip("audit API", "ADMIN_USERNAME not set"); return; }
  const res = await adminFetch("/api/admin/audit-events?limit=1");
  if (res.status !== 200) { fail("GET /api/admin/audit-events?limit=1 -> 200", `got ${res.status}`); return; }
  Array.isArray(res.body?.items)
    ? ok(`audit API readable (${res.body.items.length} item returned)`)
    : fail("audit API response has items array");
}

// ── 5. Range reads via publicUrl ─────────────────────────────────────────────

async function checkRangeReads(assets) {
  console.log("\n[asset-range-reads]");
  if (!assets) { skip("asset Range reads", "ADMIN_USERNAME not set"); return; }
  if (assets.length === 0) { skip("asset Range reads", "no READY assets found"); return; }

  for (const asset of assets.slice(0, 7)) {
    const url = asset.publicUrl;
    if (!url) { fail(`Range read ${asset.key}`, "no publicUrl in response"); continue; }
    try {
      const res = await fetch(url, { headers: { Range: "bytes=0-11" }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      [206, 200].includes(res.status)
        ? ok(`Range read ${asset.key} → ${res.status}`)
        : fail(`Range read ${asset.key}`, `got ${res.status}`);
    } catch (err) {
      fail(`Range read ${asset.key}`, err.message);
    }
  }
}

// ── 6. Worker health ─────────────────────────────────────────────────────────

async function checkWorkerHealth() {
  console.log("\n[worker-health]");
  if (!WORKER_URL) { skip("Worker /healthz", "WORKER_URL not set"); return; }

  const res = await get(`${WORKER_URL}/healthz`);
  if (res.status !== 200) { fail("GET /healthz → 200", `got ${res.status}`); return; }
  ok("GET /healthz → 200");
  res.body?.success === true ? ok("healthz success:true") : fail("healthz success:true", JSON.stringify(res.body));
}

// ── 7. Worker private-prefix blocking ────────────────────────────────────────

async function checkWorkerPrivatePrefixes() {
  console.log("\n[worker-private-prefixes]");
  if (!WORKER_URL) { skip("Worker private-prefix blocking", "WORKER_URL not set"); return; }

  const blocked = [
    "private/x.glb",
    "uploads/x.glb",
    "temp/x.glb",
    "backups/x.glb",
    "showroom-assets/private/x.glb",
  ];

  for (const path of blocked) {
    try {
      const res = await fetch(`${WORKER_URL}/${path}`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      res.status === 404
        ? ok(`Worker blocks /${path} → 404`)
        : fail(`Worker blocks /${path} → 404`, `got ${res.status}`);
    } catch (err) {
      fail(`Worker blocks /${path}`, err.message);
    }
  }
}

// ── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  if (!BACKEND_URL) {
    console.error("ERROR: BACKEND_URL is required.\n  e.g. BACKEND_URL=https://showroom-api-gzdy.onrender.com node scripts/smoke-read.js");
    process.exit(1);
  }

  console.log(`smoke-read — ${new Date().toISOString()}`);
  console.log(`  BACKEND_URL : ${BACKEND_URL}`);
  console.log(`  WORKER_URL  : ${WORKER_URL || "(not set — Worker checks skipped)"}`);
  console.log(`  ADMIN_USERNAME: ${ADMIN_USERNAME ? "[set]" : "(not set — admin checks skipped)"}`);
  console.log(`  REQUIRE_ADMIN : ${REQUIRE_ADMIN ? "yes (admin checks are mandatory)" : "no"}`);

  if (REQUIRE_ADMIN && !hasAdminCreds) {
    console.error(
      "\nFAIL: SMOKE_REQUIRE_ADMIN is set but ADMIN_USERNAME/ADMIN_PASSWORD are missing —" +
        " authenticated checks would be skipped. Configure the smoke account secrets.",
    );
    process.exit(1);
  }

  const healthOk = await checkHealth();
  if (!healthOk) {
    console.error("\nBackend is unhealthy. Aborting remaining checks.");
    console.log(`\n--- 0 passed, ${failed} failed, ${skipped} skipped ---`);
    process.exit(1);
  }

  await checkProducts();
  await checkEnvironments();

  const assets = await loadReadyAssets();
  await checkAuditEvents();
  await checkRangeReads(assets);

  await checkWorkerHealth();
  await checkWorkerPrivatePrefixes();

  console.log(`\n--- ${passed} passed, ${failed} failed, ${skipped} skipped ---`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(`Unhandled error: ${err.message}`);
  process.exit(1);
});
