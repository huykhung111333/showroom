#!/usr/bin/env node
/**
 * analyze-assets.js — Survey READY asset sizes and estimate optimization gains.
 *
 * Queries the backend admin API for all READY assets, then reports:
 *   - Current file sizes per kind (MODEL / HDR)
 *   - Estimated sizes after Draco/Meshopt compression (GLB)
 *   - Estimated sizes after HDR optimization (HDR)
 *   - Total potential savings
 *
 * Does NOT download, modify, or delete any asset.
 *
 * Required env:
 *   BACKEND_URL    — backend API origin
 *   ADMIN_USERNAME — admin username or email
 *   ADMIN_PASSWORD — admin password
 *
 * Usage:
 *   BACKEND_URL=https://... ADMIN_USERNAME=... ADMIN_PASSWORD=... node scripts/analyze-assets.js
 */
import { createAdminClient } from "./lib/adminClient.js";

const BACKEND_URL = (process.env.BACKEND_URL ?? "").replace(/\/+$/, "");
const ADMIN_USERNAME = process.env.ADMIN_USERNAME ?? "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "";

if (!BACKEND_URL) {
  console.error("ERROR: BACKEND_URL is required and must point to a readable showroom backend.");
  console.error("Usage: BACKEND_URL=https://... ADMIN_USERNAME=... ADMIN_PASSWORD=... node scripts/analyze-assets.js");
  process.exit(1);
}
if (!ADMIN_USERNAME || !ADMIN_PASSWORD) {
  console.error("ERROR: ADMIN_USERNAME and ADMIN_PASSWORD are required.");
  process.exit(1);
}
const { adminFetch } = createAdminClient({ apiBase: BACKEND_URL, username: ADMIN_USERNAME, password: ADMIN_PASSWORD });

// ── Compression estimate ratios (conservative, based on typical GLB/HDR content) ─

// Draco geometry compression: ~40-60% reduction for mesh-heavy models.
// Conservative lower bound used to avoid over-promising.
const DRACO_ESTIMATE_RATIO = 0.55; // 45% reduction

// Meshopt compression (alternative to Draco, also supported by three.js):
// ~50-65% reduction. Meshopt has smaller decoder footprint (~18 kB vs ~70 kB).
const MESHOPT_ESTIMATE_RATIO = 0.45; // 55% reduction

// HDR → KTX2 (UASTC/ETC1S): significant reduction, depends on content.
// For environment maps, ETC1S is lossy but very small (~95% reduction at low quality).
// UASTC is near-lossless but still ~70% smaller than raw .hdr.
const KTX2_UASTC_ESTIMATE_RATIO = 0.30; // 70% reduction (near-lossless)
const KTX2_ETC1S_ESTIMATE_RATIO = 0.05; // 95% reduction (lossy, smaller)

// ── Helpers ──────────────────────────────────────────────────────────────────

function fmt(bytes) {
  if (bytes == null) return "unknown";
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(2)} MB`;
  if (bytes >= 1_000) return `${(bytes / 1_000).toFixed(1)} kB`;
  return `${bytes} B`;
}

function savings(current, ratio) {
  if (current == null) return null;
  return Math.round(current * (1 - ratio));
}

// ── Main ─────────────────────────────────────────────────────────────────────

console.log(`analyze-assets — ${new Date().toISOString()}`);
console.log(`  BACKEND_URL : ${BACKEND_URL}`);
console.log(`  ADMIN_USERNAME: [set]\n`);

const assets = await loadReadyAssets();

const models = assets.filter((a) => a.kind === "MODEL");
const hdrs   = assets.filter((a) => a.kind === "HDR");

// ── MODEL analysis ────────────────────────────────────────────────────────────

console.log(`[MODEL assets] ${models.length} found`);
console.log("─".repeat(80));
let totalModelBytes = 0;
for (const asset of models) {
  const bytes = typeof asset.sizeBytes === "number" ? asset.sizeBytes : null;
  if (bytes) totalModelBytes += bytes;
  const dracoEstimate = savings(bytes, DRACO_ESTIMATE_RATIO);
  const meshoptEstimate = savings(bytes, MESHOPT_ESTIMATE_RATIO);
  const refs = asset.referencedBy?.map((r) => r.name).join(", ") || "none";
  console.log(`  ${asset.key}`);
  console.log(`    Current   : ${fmt(bytes)}`);
  if (dracoEstimate !== null) {
    console.log(`    Draco est.: ${fmt(dracoEstimate)} (–${fmt(bytes - dracoEstimate)})`);
    console.log(`    Meshopt e.: ${fmt(meshoptEstimate)} (–${fmt(bytes - meshoptEstimate)})`);
  }
  console.log(`    References: ${refs}`);
  console.log();
}

if (totalModelBytes > 0) {
  const totalDraco = Math.round(totalModelBytes * DRACO_ESTIMATE_RATIO);
  const totalMeshopt = Math.round(totalModelBytes * MESHOPT_ESTIMATE_RATIO);
  console.log(`  Total MODEL : ${fmt(totalModelBytes)}`);
  console.log(`  After Draco : ${fmt(totalDraco)} (–${fmt(totalModelBytes - totalDraco)} saved)`);
  console.log(`  After Meshopt: ${fmt(totalMeshopt)} (–${fmt(totalModelBytes - totalMeshopt)} saved)`);
  console.log();
}

// ── HDR analysis ──────────────────────────────────────────────────────────────

console.log(`[HDR assets] ${hdrs.length} found`);
console.log("─".repeat(80));
let totalHdrBytes = 0;
for (const asset of hdrs) {
  const bytes = typeof asset.sizeBytes === "number" ? asset.sizeBytes : null;
  if (bytes) totalHdrBytes += bytes;
  const ktx2Uastc = savings(bytes, KTX2_UASTC_ESTIMATE_RATIO);
  const ktx2Etc1s = savings(bytes, KTX2_ETC1S_ESTIMATE_RATIO);
  const refs = asset.referencedBy?.map((r) => r.name).join(", ") || "none";
  console.log(`  ${asset.key}`);
  console.log(`    Current      : ${fmt(bytes)}`);
  if (ktx2Uastc !== null) {
    console.log(`    KTX2 UASTC e.: ${fmt(ktx2Uastc)} (near-lossless, –${fmt(bytes - ktx2Uastc)})`);
    console.log(`    KTX2 ETC1S e.: ${fmt(ktx2Etc1s)} (lossy, –${fmt(bytes - ktx2Etc1s)})`);
  }
  console.log(`    References: ${refs}`);
  console.log();
}

if (totalHdrBytes > 0) {
  const totalUastc = Math.round(totalHdrBytes * KTX2_UASTC_ESTIMATE_RATIO);
  const totalEtc1s = Math.round(totalHdrBytes * KTX2_ETC1S_ESTIMATE_RATIO);
  console.log(`  Total HDR     : ${fmt(totalHdrBytes)}`);
  console.log(`  KTX2 UASTC e. : ${fmt(totalUastc)} (–${fmt(totalHdrBytes - totalUastc)})`);
  console.log(`  KTX2 ETC1S e. : ${fmt(totalEtc1s)} (–${fmt(totalHdrBytes - totalEtc1s)})`);
  console.log();
}

// ── Summary ───────────────────────────────────────────────────────────────────

const total = totalModelBytes + totalHdrBytes;
console.log("─".repeat(80));
console.log(`[Summary]`);
console.log(`  Total asset storage : ${fmt(total)}`);
console.log(`  MODEL (${models.length} files)    : ${fmt(totalModelBytes)}`);
console.log(`  HDR   (${hdrs.length} files)    : ${fmt(totalHdrBytes)}`);
console.log();
console.log(`[Recommended next steps]`);
console.log(`  1. Run gltf-transform for GLB compression:`);
console.log(`       npx @gltf-transform/cli optimize input.glb output.glb --compress draco`);
console.log(`       npx @gltf-transform/cli optimize input.glb output.glb --compress meshopt`);
console.log(`  2. Convert HDR to KTX2 (requires KTX-Software tools):`);
console.log(`       toktx --genmipmap --uastc output.ktx2 input.hdr    # near-lossless`);
console.log(`       toktx --genmipmap --encode etc1s output.ktx2 input.hdr  # lossy, smaller`);
console.log(`  3. Upload optimized files as new versioned assets:`);
console.log(`       Key pattern: public/products/{id}/model/model-v2.glb`);
console.log(`  4. Use Admin UI to replace asset references (atomic, rollback available).`);
console.log(`  5. Validate and publish. Old assets remain until manually cleaned up.`);

async function loadReadyAssets() {
  const limit = 100;
  const assets = [];

  for (let offset = 0; ; offset += limit) {
    const res = await adminFetch(`/api/admin/assets?status=READY&limit=${limit}&offset=${offset}`);

    if (!res.ok) {
      console.error(`ERROR: GET /api/admin/assets failed: HTTP ${res.status} — ${JSON.stringify(res.body)}`);
      process.exit(1);
    }

    const page = res.body;
    if (!Array.isArray(page)) {
      console.error("ERROR: Unexpected response format from GET /api/admin/assets.");
      process.exit(1);
    }

    assets.push(...page);
    if (page.length < limit) return assets;
  }
}
