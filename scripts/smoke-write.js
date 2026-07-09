#!/usr/bin/env node
/**
 * smoke-write.js — Write lifecycle smoke test.
 *
 * Exercises the full upload lifecycle against a live backend:
 *   create upload → presigned PUT → complete → verify Range read → delete → verify gone
 *
 * SAFETY REQUIREMENTS — read before running:
 *   - Requires TARGET_ENVIRONMENT=staging and flag: --allow-staging-write
 *   - Refuses targets with known production indicators
 *   - Only writes to the key namespace: public/tests/staging-smoke/
 *   - Self-cleans on any failure (attempts asset deletion in finally block)
 *   - Never logs the presigned URL or admin password
 *   - CI pipelines must NOT run this script automatically on production
 *
 * Required env:
 *   BACKEND_URL    — backend API origin
 *   ADMIN_USERNAME — admin username or email
 *   ADMIN_PASSWORD — admin password
 *
 * Optional env:
 *   WORKER_URL     — Worker origin for post-complete verification
 *
 * Usage:
 *   TARGET_ENVIRONMENT=staging BACKEND_URL=... ADMIN_USERNAME=... ADMIN_PASSWORD=... node scripts/smoke-write.js --allow-staging-write
 *
 * Exit code 0 = lifecycle completed and cleaned up successfully.
 * Exit code 1 = error or missing flag.
 */

import { randomUUID } from "node:crypto";
import { createAdminClient } from "./lib/adminClient.js";

// ── Guard: explicit opt-in flag ───────────────────────────────────────────────

if (!process.argv.includes("--allow-staging-write")) {
  console.error("ERROR: Staging write lifecycle requires: --allow-staging-write");
  console.error("       This prevents accidental execution in CI pipelines.");
  console.error("\nUsage:");
  console.error("  TARGET_ENVIRONMENT=staging BACKEND_URL=... ADMIN_USERNAME=... ADMIN_PASSWORD=... node scripts/smoke-write.js --allow-staging-write");
  process.exit(1);
}

// ── Env validation ────────────────────────────────────────────────────────────

const BACKEND_URL = parseOrigin(process.env.BACKEND_URL ?? "", "BACKEND_URL");
const WORKER_URL  = parseOrigin(process.env.WORKER_URL ?? "", "WORKER_URL", { optional: true });
const ADMIN_USERNAME = process.env.ADMIN_USERNAME ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";
const TARGET_ENVIRONMENT = process.env.TARGET_ENVIRONMENT ?? "";
const STAGING_TEST_PRODUCT_ID = process.env.STAGING_TEST_PRODUCT_ID ?? "";

if (!BACKEND_URL) {
  console.error("ERROR: BACKEND_URL is required.");
  process.exit(1);
}
if (!ADMIN_USERNAME || !ADMIN_PASSWORD) {
  console.error("ERROR: ADMIN_USERNAME and ADMIN_PASSWORD are required. Refusing to run without auth.");
  process.exit(1);
}
if (TARGET_ENVIRONMENT !== "staging") {
  console.error("ERROR: TARGET_ENVIRONMENT must be exactly staging.");
  process.exit(1);
}
if (/production|(^|[.-])prod([.-]|$)|showroom-api-gzdy\.onrender\.com/i.test(new URL(BACKEND_URL).hostname)) {
  console.error("ERROR: BACKEND_URL appears to be production. Refusing staging writes.");
  process.exit(1);
}
if (STAGING_TEST_PRODUCT_ID && !STAGING_TEST_PRODUCT_ID.startsWith("staging-smoke-")) {
  console.error("ERROR: STAGING_TEST_PRODUCT_ID must start with staging-smoke-.");
  process.exit(1);
}

const TEST_KEY_PREFIX = "public/tests/staging-smoke";

// ── Minimal valid GLB (52 bytes) ──────────────────────────────────────────────
// glTF 2.0 binary with a single JSON chunk containing {"asset":{"version":"2.0"}}

function buildMinimalGlb() {
  const json = '{"asset":{"version":"2.0"}}';
  // Pad JSON chunk to a multiple of 4 bytes with spaces (spec requirement)
  const paddedJson = json.padEnd(Math.ceil(json.length / 4) * 4, " ");
  const chunkDataLen = Buffer.byteLength(paddedJson, "utf8");
  const totalLen = 12 /* file header */ + 8 /* chunk header */ + chunkDataLen;

  const buf = Buffer.alloc(totalLen);
  buf.write("glTF", 0, "ascii");       // magic
  buf.writeUInt32LE(2, 4);             // glTF version
  buf.writeUInt32LE(totalLen, 8);      // total file length
  buf.writeUInt32LE(chunkDataLen, 12); // chunk 0 data length
  buf.writeUInt32LE(0x4e4f534a, 16);  // chunk 0 type: JSON
  buf.write(paddedJson, 20, "utf8");   // chunk 0 data
  return buf;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const { adminFetch } = createAdminClient({ apiBase: BACKEND_URL, username: ADMIN_USERNAME, password: ADMIN_PASSWORD });

let stepCount = 0;
function step(name) {
  stepCount++;
  process.stdout.write(`  [${stepCount}] ${name} ... `);
}
function done(detail = "ok") { console.log(detail); }
function abort(detail) {
  console.log(`FAIL — ${detail}`);
}

// ── Main lifecycle ────────────────────────────────────────────────────────────

async function main() {
  console.log(`smoke-write — ${new Date().toISOString()}`);
  console.log(`  BACKEND_URL : ${BACKEND_URL}`);
  console.log(`  WORKER_URL  : ${WORKER_URL || "(not set)"}`);
  console.log(`  ADMIN_USERNAME: [set]`);
  console.log(`  Key namespace: ${TEST_KEY_PREFIX}/\n`);

  const uuid = randomUUID();
  const assetKey = `${TEST_KEY_PREFIX}/smoke-${uuid}.glb`;
  const glbBuf   = buildMinimalGlb();
  let assetId    = null;
  let previousAssetId = null;
  let replacementActive = false;
  const expectedAuditEvents = [];
  let exitCode   = 0;

  try {
    // Step 1: Create upload
    step("create upload");
    const createRes = await adminFetch("/api/admin/uploads", {
      method: "POST",
      body: JSON.stringify({
        key: assetKey,
        kind: "MODEL",
        filename: `smoke-${uuid}.glb`,
        declaredSizeBytes: glbBuf.length,
        declaredContentType: "model/gltf-binary",
      }),
    });
    if (!createRes.ok) throw new Error(`create upload failed: ${createRes.status} ${JSON.stringify(createRes.body)}`);
    assetId = createRes.body.asset.id;
    expectedAuditEvents.push(expectedAudit(createRes, "upload.create", "Asset", assetId));
    const uploadDetails = createRes.body.upload;
    done(`assetId=${assetId}`);

    // Step 2: PUT to presigned URL (URL is NOT logged)
    step("PUT file to presigned URL");
    const putRes = await fetch(uploadDetails.url /* never logged */, {
      method: uploadDetails.method,
      headers: {
        "Content-Type": uploadDetails.headers["Content-Type"],
        ...(uploadDetails.headers["If-None-Match"]
          ? { "If-None-Match": uploadDetails.headers["If-None-Match"] }
          : {}),
      },
      body: glbBuf,
    });
    if (putRes.status !== 200 && putRes.status !== 204) {
      throw new Error(`presigned PUT failed: HTTP ${putRes.status}`);
    }
    done(`HTTP ${putRes.status}`);

    // Step 3: Complete upload (validate + promote)
    step("complete upload");
    const completeRes = await adminFetch(`/api/admin/uploads/${assetId}/complete`, { method: "POST" });
    if (!completeRes.ok) throw new Error(`complete failed: ${completeRes.status} ${JSON.stringify(completeRes.body)}`);
    const completedAsset = completeRes.body;
    expectedAuditEvents.push(expectedAudit(completeRes, "upload.complete", "Asset", assetId));
    if (completedAsset.status !== "READY") {
      throw new Error(`asset status after complete: ${completedAsset.status} — ${JSON.stringify(completedAsset.validationErrors)}`);
    }
    // The server appends a uniqueness suffix to new asset keys (see
    // uploadService.js uniquifyKey), so the stored key can differ from the
    // one requested. Use the server's actual key for any public URL checks.
    const storedAssetKey = completedAsset.key;
    done(`status=${completedAsset.status}`);

    // Step 4: Verify DB record is READY
    step("verify asset READY in DB");
    const getRes = await adminFetch(`/api/admin/assets/${assetId}`);
    if (!getRes.ok) throw new Error(`GET asset failed: ${getRes.status}`);
    if (getRes.body.status !== "READY") throw new Error(`expected READY, got ${getRes.body.status}`);
    done("READY");

    // Step 5: Verify Worker Range read (optional)
    if (WORKER_URL) {
      step("verify Worker Range read");
      const rangeRes = await fetch(`${WORKER_URL}/${storedAssetKey}`, {
        headers: { Range: "bytes=0-11" },
      });
      if (rangeRes.status !== 206 && rangeRes.status !== 200) {
        throw new Error(`Worker Range read failed: HTTP ${rangeRes.status}`);
      }
      done(`HTTP ${rangeRes.status}`);
    }

    if (STAGING_TEST_PRODUCT_ID) {
      step("replace staging test Product asset");
      const productRes = await adminFetch(`/api/admin/products/${encodeURIComponent(STAGING_TEST_PRODUCT_ID)}/config`);
      previousAssetId = productRes.body?.modelAsset?.id;
      if (!productRes.ok || !previousAssetId) throw new Error("staging test Product must have a previous model Asset");
      const replaceRes = await adminFetch(`/api/admin/products/${encodeURIComponent(STAGING_TEST_PRODUCT_ID)}/model-asset`, {
        method: "PATCH",
        body: JSON.stringify({ assetId }),
      });
      if (!replaceRes.ok) throw new Error(`replace failed: HTTP ${replaceRes.status}`);
      expectedAuditEvents.push(expectedAudit(
        replaceRes,
        "asset.replace",
        "Product",
        STAGING_TEST_PRODUCT_ID,
        { assetId },
      ));
      replacementActive = true;
      done("ok");

      step("rollback staging test Product asset");
      const rollbackRes = await adminFetch(`/api/admin/products/${encodeURIComponent(STAGING_TEST_PRODUCT_ID)}/model-asset`, {
        method: "PATCH",
        body: JSON.stringify({ assetId: previousAssetId }),
      });
      if (!rollbackRes.ok) throw new Error(`rollback failed: HTTP ${rollbackRes.status}`);
      expectedAuditEvents.push(expectedAudit(
        rollbackRes,
        "asset.replace",
        "Product",
        STAGING_TEST_PRODUCT_ID,
        { assetId: previousAssetId },
      ));
      replacementActive = false;
      done("ok");

      step("verify replacement and rollback audit events");
      await waitForAuditEvents(expectedAuditEvents.filter((event) => event.targetType === "Product"));
      done("current replacement and rollback events");
    }

    // Step 6: Delete asset
    step("delete asset");
    const deletedAssetId = assetId;
    const deleteRes = await adminFetch(`/api/admin/assets/${assetId}`, { method: "DELETE" });
    if (deleteRes.status !== 204) throw new Error(`delete failed: ${deleteRes.status}`);
    expectedAuditEvents.push(expectedAudit(deleteRes, "asset.delete", "Asset", deletedAssetId));
    assetId = null; // mark as deleted — cleanup block will skip
    done("HTTP 204");

    // Step 7: Verify DB record gone
    step("verify asset removed from DB");
    const afterDeleteRes = await adminFetch(`/api/admin/assets/${deletedAssetId}`);
    if (afterDeleteRes.status !== 404) {
      throw new Error(`expected 404 after delete, got ${afterDeleteRes.status}`);
    }
    done("HTTP 404");

    // Step 8: Verify Worker returns 404 (optional)
    if (WORKER_URL) {
      step("verify Worker returns 404 after delete");
      const afterWorkerRes = await fetch(`${WORKER_URL}/${storedAssetKey}`);
      if (afterWorkerRes.status !== 404) {
        throw new Error(`expected Worker 404, got ${afterWorkerRes.status}`);
      }
      done("HTTP 404");
    }

    step("verify audit events");
    await waitForAuditEvents(expectedAuditEvents.filter((event) => event.targetType === "Asset"));
    done("current create, complete, delete events");

    console.log(`\n--- smoke-write PASSED (${stepCount} steps) ---`);

  } catch (err) {
    abort(err.message);
    exitCode = 1;
    console.error(`\nsmoke-write FAILED: ${err.message}`);
  } finally {
    if (replacementActive && previousAssetId && STAGING_TEST_PRODUCT_ID) {
      process.stdout.write("\n  [cleanup] rolling back staging test Product reference ... ");
      try {
        const rollback = await adminFetch(`/api/admin/products/${encodeURIComponent(STAGING_TEST_PRODUCT_ID)}/model-asset`, {
          method: "PATCH",
          body: JSON.stringify({ assetId: previousAssetId }),
        });
        if (rollback.ok) {
          console.log("ok");
        } else {
          exitCode = 1;
          console.log(`HTTP ${rollback.status} - manual rollback required`);
          console.error(`  Restore Product ${STAGING_TEST_PRODUCT_ID} to Asset ${previousAssetId}.`);
        }
      } catch {
        exitCode = 1;
        console.log("failed - manual rollback required");
        console.error(`  Restore Product ${STAGING_TEST_PRODUCT_ID} to Asset ${previousAssetId}.`);
      }
    }
    // Cleanup: attempt to delete the asset if it wasn't already deleted
    if (assetId !== null) {
      process.stdout.write(`\n  [cleanup] deleting asset ${assetId} ... `);
      try {
        const cleanupRes = await adminFetch(`/api/admin/assets/${assetId}`, { method: "DELETE" });
        if (cleanupRes.status === 204) {
          console.log("ok");
        } else {
          exitCode = 1;
          console.log(`HTTP ${cleanupRes.status} - manual cleanup required`);
          console.error(`  Delete Asset ${assetId} with key ${assetKey}.`);
        }
      } catch (cleanupErr) {
        exitCode = 1;
        console.log(`failed (${cleanupErr.message}) — manual cleanup may be required`);
        console.error(`  Delete Asset ${assetId} with key ${assetKey}.`);
      }
    }
  }

  process.exit(exitCode);
}

function parseOrigin(value, name, { optional = false } = {}) {
  if (!value && optional) return "";
  if (!value) return "";
  let url;
  try {
    url = new URL(value);
  } catch {
    console.error(`ERROR: ${name} must be a valid HTTP(S) origin.`);
    process.exit(1);
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.pathname && url.pathname !== "/")
  ) {
    console.error(`ERROR: ${name} must be an HTTP(S) origin without credentials, path, query, or fragment.`);
    process.exit(1);
  }
  return url.origin;
}

function expectedAudit(response, action, targetType, targetId, metadata = {}) {
  if (!response.requestId) throw new Error(`${action} response is missing x-request-id`);
  return { requestId: response.requestId, action, targetType, targetId, metadata, success: true };
}

async function waitForAuditEvents(expectedEvents) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const found = [];
    for (const expected of expectedEvents) {
      const result = await adminFetch(
        `/api/admin/audit-events?targetType=${encodeURIComponent(expected.targetType)}&targetId=${encodeURIComponent(expected.targetId)}&action=${encodeURIComponent(expected.action)}&limit=100`,
      );
      if (!result.ok) throw new Error(`audit query failed: HTTP ${result.status}`);
      found.push((result.body?.items ?? []).some((event) => auditMatches(event, expected)));
    }
    if (found.every(Boolean)) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  const missing = expectedEvents.map((event) => `${event.action}:${event.requestId}`).join(", ");
  throw new Error(`missing current-run audit events: ${missing}`);
}

function auditMatches(event, expected) {
  return event.requestId === expected.requestId &&
    event.action === expected.action &&
    event.targetType === expected.targetType &&
    event.targetId === expected.targetId &&
    event.success === expected.success &&
    Object.entries(expected.metadata).every(([key, value]) => event.metadata?.[key] === value);
}

main().catch((err) => {
  console.error(`Unhandled error: ${err.message}`);
  process.exit(1);
});
