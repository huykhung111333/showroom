#!/usr/bin/env node
/**
 * smoke-write.js — Write lifecycle smoke test.
 *
 * Exercises the full upload lifecycle against a live backend:
 *   create upload → presigned PUT → complete → verify Range read → delete → verify gone
 *
 * SAFETY REQUIREMENTS — read before running:
 *   - Requires the explicit flag:  --allow-write-smoke
 *   - Only writes to the key namespace:  public/tests/write-smoke/
 *   - Self-cleans on any failure (attempts asset deletion in finally block)
 *   - Never logs the presigned URL or admin API key
 *   - CI pipelines must NOT run this script automatically on production
 *
 * Required env:
 *   BACKEND_URL    — backend API origin
 *   ADMIN_API_KEY  — admin API key (required; refused without it)
 *
 * Optional env:
 *   WORKER_URL     — Worker origin for post-complete verification
 *
 * Usage:
 *   BACKEND_URL=... ADMIN_API_KEY=... node scripts/smoke-write.js --allow-write-smoke
 *
 * Exit code 0 = lifecycle completed and cleaned up successfully.
 * Exit code 1 = error or missing flag.
 */

import { randomUUID } from "node:crypto";

// ── Guard: explicit opt-in flag ───────────────────────────────────────────────

if (!process.argv.includes("--allow-write-smoke")) {
  console.error("ERROR: Write lifecycle smoke test requires the explicit flag: --allow-write-smoke");
  console.error("       This prevents accidental execution in CI pipelines.");
  console.error("\nUsage:");
  console.error("  BACKEND_URL=... ADMIN_API_KEY=... node scripts/smoke-write.js --allow-write-smoke");
  process.exit(1);
}

// ── Env validation ────────────────────────────────────────────────────────────

const BACKEND_URL = (process.env.BACKEND_URL ?? "").replace(/\/+$/, "");
const WORKER_URL  = (process.env.WORKER_URL ?? "").replace(/\/+$/, "");
const ADMIN_API_KEY = process.env.ADMIN_API_KEY ?? "";

if (!BACKEND_URL) {
  console.error("ERROR: BACKEND_URL is required.");
  process.exit(1);
}
if (!ADMIN_API_KEY) {
  console.error("ERROR: ADMIN_API_KEY is required. Refusing to run without auth.");
  process.exit(1);
}

const TEST_KEY_PREFIX = "public/tests/write-smoke";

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

async function adminFetch(path, options = {}) {
  const res = await fetch(`${BACKEND_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      "x-admin-api-key": ADMIN_API_KEY, // never logged
      ...options.headers,
    },
  });
  const body = res.status === 204 ? null : await res.json().catch(() => null);
  return { status: res.status, ok: res.ok, body };
}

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
  console.log(`  ADMIN_API_KEY: [set]`);
  console.log(`  Key namespace: ${TEST_KEY_PREFIX}/\n`);

  const uuid = randomUUID();
  const assetKey = `${TEST_KEY_PREFIX}/smoke-${uuid}.glb`;
  const glbBuf   = buildMinimalGlb();
  let assetId    = null;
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
    if (completedAsset.status !== "READY") {
      throw new Error(`asset status after complete: ${completedAsset.status} — ${JSON.stringify(completedAsset.validationErrors)}`);
    }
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
      const rangeRes = await fetch(`${WORKER_URL}/${assetKey}`, {
        headers: { Range: "bytes=0-11" },
      });
      if (rangeRes.status !== 206 && rangeRes.status !== 200) {
        throw new Error(`Worker Range read failed: HTTP ${rangeRes.status}`);
      }
      done(`HTTP ${rangeRes.status}`);
    }

    // Step 6: Delete asset
    step("delete asset");
    const deletedAssetId = assetId;
    const deleteRes = await adminFetch(`/api/admin/assets/${assetId}`, { method: "DELETE" });
    if (deleteRes.status !== 204) throw new Error(`delete failed: ${deleteRes.status}`);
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
      const afterWorkerRes = await fetch(`${WORKER_URL}/${assetKey}`);
      if (afterWorkerRes.status !== 404) {
        throw new Error(`expected Worker 404, got ${afterWorkerRes.status}`);
      }
      done("HTTP 404");
    }

    console.log(`\n--- smoke-write PASSED (${stepCount} steps) ---`);

  } catch (err) {
    abort(err.message);
    exitCode = 1;
    console.error(`\nsmoke-write FAILED: ${err.message}`);
  } finally {
    // Cleanup: attempt to delete the asset if it wasn't already deleted
    if (assetId !== null) {
      process.stdout.write(`\n  [cleanup] deleting asset ${assetId} ... `);
      try {
        const cleanupRes = await adminFetch(`/api/admin/assets/${assetId}`, { method: "DELETE" });
        console.log(cleanupRes.status === 204 ? "ok" : `HTTP ${cleanupRes.status}`);
      } catch (cleanupErr) {
        console.log(`failed (${cleanupErr.message}) — manual cleanup may be required`);
        console.error(`  Orphaned asset key: ${assetKey}`);
      }
    }
  }

  process.exit(exitCode);
}

main().catch((err) => {
  console.error(`Unhandled error: ${err.message}`);
  process.exit(1);
});
