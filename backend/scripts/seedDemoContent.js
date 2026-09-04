#!/usr/bin/env node
/**
 * seedDemoContent.js
 *
 * Seeds fully-featured DEMO products + showrooms + an HDR environment onto a
 * running backend, using ONLY the real admin API (session-cookie auth). It
 * uploads CC0 GLB/HDR files through the normal presigned-upload pipeline, then
 * drives the draft/publish editor flow so every product/showroom is genuinely
 * PUBLISHED with the full v2 feature set (variants, rich hotspots, tour, intro,
 * HDR environment, showroom placements).
 *
 * All demo content is tagged for cleanup:
 *   - Products / Showrooms → name starts with "[DEMO] ", slug starts "demo-"
 *   - Environments         → id starts with "demo-env-"
 *   - Assets               → key starts with "models/demo-" | "environments/demo-"
 *
 * Env vars (required):
 *   ADMIN_USERNAME, ADMIN_PASSWORD, BACKEND_URL
 * Env var (optional):
 *   DEMO_ASSET_DIR  — dir holding models/*.glb and hdr/*.hdr (default: scratchpad)
 *
 * Usage:
 *   node scripts/seedDemoContent.js --dry-run        # print plan, no writes
 *   node scripts/seedDemoContent.js                  # PILOT (2 products, 1 showroom)
 *   node scripts/seedDemoContent.js --full           # full catalog
 *   node scripts/seedDemoContent.js --clean          # remove all [DEMO]/demo- content
 */
import "dotenv/config";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { getBounds } from "@gltf-transform/functions";
import { createAdminClient } from "../../scripts/lib/adminClient.js";
import { collectAdminListPages } from "../../scripts/lib/adminListEnvelope.js";
import { renderPreviewPng } from "../src/lib/previewRenderer.js";

const BACKEND_URL = (process.env.BACKEND_URL ?? "https://showroom-api-gzdy.onrender.com").replace(/\/+$/, "");
// Public origin that serves R2 objects (the asset-proxy Worker). Used to fetch
// an uploaded model back for offline thumbnail rendering.
const WORKER_BASE = (process.env.ASSET_WORKER_BASE_URL ?? "https://showroom-production-assets.huykhug98.workers.dev").replace(/\/+$/, "");
const ADMIN_USERNAME = process.env.ADMIN_USERNAME;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const ASSET_DIR = process.env.DEMO_ASSET_DIR
  ?? "C:/Users/Huy/AppData/Local/Temp/claude/c--Study-showroom/40280370-b35f-44e7-bfae-e3cad79b25f8/scratchpad/assets";

const issues = [];
function recordIssue(severity, where, message) {
  issues.push({ severity, where, message });
  console.warn(`  ! [${severity}] ${where}: ${message}`);
}

// ── HTTP helpers ────────────────────────────────────────────────────────────
let _admin;
function admin() {
  if (!_admin) _admin = createAdminClient({ apiBase: BACKEND_URL, username: ADMIN_USERNAME, password: ADMIN_PASSWORD }).adminFetch;
  return _admin;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, p, body) {
  // Light throttle: admin API allows 60 req/min. Spacing mutating calls keeps
  // the larger --full run comfortably under the limit.
  if (method !== "GET") await sleep(300);
  const res = await admin()(p, { method, body: body ? JSON.stringify(body) : undefined });
  if (!res.ok) {
    const detail = res.body?.message ?? JSON.stringify(res.body);
    const err = new Error(`${method} ${p} → ${res.status}: ${detail}`);
    err.status = res.status;
    err.body = res.body;
    throw err;
  }
  return res.body;
}

// ── Upload pipeline (reserve → presigned PUT → complete) ─────────────────────
const CONTENT_TYPE = { ".glb": "model/gltf-binary", ".hdr": "image/vnd.radiance", ".png": "image/png" };
const KIND_BY_EXT = { ".glb": "MODEL", ".hdr": "HDR", ".png": "IMAGE" };

// Reserve → presigned PUT → complete, for an in-memory buffer (used for
// rendered thumbnails). Returns the completed asset ({ id, key, status }).
async function uploadBuffer(buffer, requestedKey, kind, contentType, filename) {
  const reserve = await api("POST", "/api/admin/uploads", {
    key: requestedKey, kind, filename,
    declaredSizeBytes: buffer.length, declaredContentType: contentType,
  });
  const put = await fetch(reserve.upload.url, { method: reserve.upload.method, headers: reserve.upload.headers, body: buffer });
  if (!put.ok) throw new Error(`R2 presigned PUT failed (${put.status}) for ${requestedKey}`);
  const complete = await api("POST", `/api/admin/uploads/${encodeURIComponent(reserve.asset.id)}/complete`);
  if (complete.status !== "READY") throw new Error(`Asset ${requestedKey} not READY (status=${complete.status})`);
  return complete;
}

// Render a catalog thumbnail for an already-uploaded model (fetched back from
// the public Worker origin), upload it as an IMAGE asset, and return its id.
// Thumbnails are best-effort: a failure records an issue and returns null so
// the product still publishes.
async function generateModelThumbnail(modelKey, stem) {
  try {
    const png = await renderPreviewPng({ assetKind: "MODEL", assetUrl: `${WORKER_BASE}/${modelKey}`, timeoutMs: 60000 });
    const asset = await uploadBuffer(png, `images/demo-${stem}.png`, "IMAGE", "image/png", `demo-${stem}.png`);
    console.log(`    thumbnail → ${asset.key} (${(png.length / 1024).toFixed(0)} KB)`);
    return asset.id;
  } catch (err) {
    recordIssue("medium", `thumbnail ${stem}`, err.message);
    return null;
  }
}

async function uploadAsset(filePath, requestedKey) {
  const ext = path.extname(filePath).toLowerCase();
  const kind = KIND_BY_EXT[ext];
  const contentType = CONTENT_TYPE[ext];
  const details = await stat(filePath);
  const bytes = await readFile(filePath);

  const reserve = await api("POST", "/api/admin/uploads", {
    key: requestedKey,
    kind,
    filename: path.basename(filePath),
    declaredSizeBytes: details.size,
    declaredContentType: contentType,
  });

  const put = await fetch(reserve.upload.url, {
    method: reserve.upload.method,
    headers: reserve.upload.headers,
    body: bytes,
  });
  if (!put.ok) throw new Error(`R2 presigned PUT failed (${put.status}) for ${requestedKey}`);

  const complete = await api("POST", `/api/admin/uploads/${encodeURIComponent(reserve.asset.id)}/complete`);
  if (complete.status !== "READY") {
    throw new Error(`Asset ${requestedKey} not READY after complete (status=${complete.status}, errors=${JSON.stringify(complete.validationErrors)})`);
  }
  console.log(`    uploaded ${complete.key} (${(details.size / 1e6).toFixed(1)} MB) → READY`);
  return complete; // { id, key, status, ... }
}

const GLTF_IO = new NodeIO().registerExtensions(ALL_EXTENSIONS);

// Read material names (for building real color/material variants) and the
// model's largest bounding-box dimension (for normalizing placement scale and
// scaling hotspot/camera positions to the model's real-world size).
async function readModelMeta(filePath) {
  try {
    const doc = await GLTF_IO.readBinary(new Uint8Array(await readFile(filePath)));
    const materialNames = doc.getRoot().listMaterials().map((m) => m.getName()).filter(Boolean);
    let maxDim = 1;
    const scene = doc.getRoot().listScenes()[0];
    if (scene) {
      const b = getBounds(scene);
      maxDim = Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) || 1;
    }
    return { materialNames, maxDim };
  } catch (err) {
    recordIssue("low", filePath, `Could not read model meta: ${err.message}`);
    return { materialNames: [], maxDim: 1 };
  }
}

// ── Config builders (full v2 feature set) ────────────────────────────────────
// Valid drei <Environment preset> names — products render the environment by
// passing environmentConfig.id straight into drei as a preset (see
// ProductViewerScene.jsx). This is NOT a catalog environment id (that concept
// is showroom-only, resolved server-side to an HDR).
const DREI_ENV_PRESETS = ["apartment", "city", "dawn", "forest", "lobby", "night", "park", "studio", "sunset", "warehouse"];

function buildProductConfig({ slug, description, modelAssetId, materialNames, envPreset, maxDim = 1 }) {
  const presetId = DREI_ENV_PRESETS.includes(envPreset) ? envPreset : "studio";
  // Position hotspots/cameras relative to the model's real size so they land on
  // the surface and frame sensibly whether the model is 2 cm or 7 m across.
  const u = maxDim || 1;
  const v = (x, y, z) => [x * u, y * u, z * u];
  const target = materialNames.length ? materialNames : undefined; // undefined only valid for preserveOriginal
  const colors = [
    { id: "original", label: "Nguyên bản", preserveOriginal: true },
    ...(target ? [
      { id: `${slug}-red`, label: "Đỏ ruby", value: "#c0392b", targetMaterialNames: target },
      { id: `${slug}-blue`, label: "Xanh dương", value: "#2563eb", targetMaterialNames: target },
      { id: `${slug}-green`, label: "Xanh lá", value: "#16a34a", targetMaterialNames: target },
    ] : []),
  ];
  const materials = target ? [
    { id: `${slug}-matte`, label: "Nhám", roughness: 0.9, metalness: 0.0, targetMaterialNames: target },
    { id: `${slug}-metal`, label: "Kim loại", roughness: 0.2, metalness: 1.0, targetMaterialNames: target },
  ] : [];

  const tour = {
    enabled: true,
    autoPlay: false,
    loopMode: "none",
    steps: [
      { localId: `${slug}-t1`, order: 0, title: "Tổng quan", cameraPosition: v(0.0, 0.5, 1.8), cameraTarget: v(0, 0.3, 0), transitionPreset: "smooth_orbit", duration: 2000, dwellDuration: 3000 },
      { localId: `${slug}-t2`, order: 1, title: "Chi tiết mặt trước", cameraPosition: v(0.8, 0.35, 1.0), cameraTarget: v(0, 0.25, 0), transitionPreset: "fly_in", duration: 2000, dwellDuration: 3000 },
    ],
  };

  const hotspots = [
    {
      localId: `${slug}-h1`,
      title: "Chất liệu cao cấp",
      description: "Điểm nhấn về chất liệu.",
      markerPosition: v(0.25, 0.4, 0.3),
      marker: { position: v(0.25, 0.4, 0.3), style: { shape: "ring", color: "#ff5a5f", size: 1, idleAnimation: "blink" } },
      focus: { enabled: true, cameraPosition: v(0.6, 0.5, 1.1), target: v(0, 0.3, 0), transitionPreset: "smooth_orbit", durationMs: 1500, easingId: "ease_out" },
      action: { type: "show_panel", title: "Chất liệu cao cấp", body: "Bề mặt hoàn thiện tỉ mỉ.", richBody: "**Chất liệu** cao cấp\n- Bền bỉ\n- Sang trọng\n- Dễ vệ sinh" },
      layerId: "features",
      visibilityRule: { mode: "always" },
    },
    {
      localId: `${slug}-h2`,
      title: "Đổi màu nhanh",
      description: "Bấm để đổi sang màu đỏ.",
      markerPosition: v(-0.25, 0.3, 0.28),
      marker: { position: v(-0.25, 0.3, 0.28), style: { shape: "dot", color: "#2563eb", size: 1, idleAnimation: "pulse" } },
      focus: { enabled: true, cameraPosition: v(-0.6, 0.4, 1.1), target: v(0, 0.25, 0), transitionPreset: "dolly_in", durationMs: 1200, easingId: "smooth" },
      action: target ? { type: "toggle_variant", title: "Đổi màu", variantColorId: `${slug}-red` } : { type: "show_callout", title: "Thông tin", body: "Sản phẩm demo" },
      layerId: "variants",
      visibilityRule: { mode: "always" },
    },
    {
      localId: `${slug}-h3`,
      title: "Tìm hiểu thêm",
      description: "Liên kết ngoài.",
      markerPosition: v(0.0, 0.55, -0.25),
      marker: { position: v(0.0, 0.55, -0.25), style: { shape: "ring", color: "#16a34a", size: 1, idleAnimation: "blink" } },
      focus: { enabled: true, cameraPosition: v(0, 0.6, 1.3), target: v(0, 0.3, 0), transitionPreset: "fly_in", durationMs: 1800, easingId: "back" },
      action: { type: "open_url", title: "Xem thêm", url: "https://polyhaven.com" },
      layerId: "info",
      visibilityRule: { mode: "distance", maxDistance: Math.max(8, u * 4) },
    },
  ];

  return {
    slug,
    description,
    modelAssetId,
    viewMode: "orbit",
    productInfo: { brand: "Showroom Demo", material: materialNames[0] ?? "n/a" },
    environmentConfig: { id: presetId, showBackground: false, intensity: 1, backgroundBlurriness: 0.35 },
    colors,
    defaultColorId: "original",
    materials,
    defaultMaterialId: materials[0]?.id ?? null,
    hotspots,
    hotspotNavigation: { enabled: true },
    tour,
    introConfig: { preset: "arc_reveal", enabled: true, durationMs: 2500, delayMs: 0, easingId: "ease_out", intensity: 1 },
  };
}

function defaultRoomConfig() {
  return {
    width: 20, depth: 20, height: 5,
    wallColor: "#f3f4f6", floorColor: "#ffffff",
    walkSpeed: 3, eyeHeight: 1.7, lookSensitivity: 1, collisionDefault: true,
    spawnPoint: { position: [0, 0, 8], direction: [0, 0, -1] },
    navigation: { mode: "free_roam", waypoints: [], transitionSpeed: 2.5, minTransitionMs: 600, maxTransitionMs: 4000, easingId: "cinematic", markerLabelsEnabled: true, introMode: "start_at_entry" },
  };
}

function buildShowroomConfig({ name, slug, spaceType, envId, placements }) {
  return {
    name, slug, description: `Showroom demo: ${name}`, status: "DRAFT", spaceType,
    templateId: null, thumbnailAssetId: null, gallery: [],
    roomConfig: defaultRoomConfig(),
    environmentConfig: envId ? { id: envId, showBackground: true, intensity: 1, backgroundBlurriness: 0.3 } : { id: null },
    lightingConfig: { ambientIntensity: 0.8, dirIntensity: 1.2, shadowEnabled: true, ceilingLights: [] },
    backgroundConfig: null, floorConfig: null, wallConfig: null,
    startCamera: { position: [0, 2, 10], target: [0, 1, 0], fov: 60 },
    introConfig: null,
    uiConfig: { showProductList: true, allowScreenshot: true, allowFullscreen: true, allowHideUi: true },
    placements,
  };
}

// ── Seed steps ───────────────────────────────────────────────────────────────
async function ensureEnvironment(spec, dryRun) {
  console.log(`→ Environment ${spec.id} (${spec.name})`);
  if (dryRun) { console.log(`    [dry-run] upload ${spec.hdrFile} + POST /api/admin/environments`); return { id: spec.id, hdrKey: "dry" }; }
  const hdrAsset = await uploadAsset(path.join(ASSET_DIR, spec.hdrFile), `environments/demo-${spec.stem}.hdr`);
  try {
    await api("POST", "/api/admin/environments", {
      id: spec.id, name: spec.name, hdrUrl: hdrAsset.key, status: "PUBLIC", isDefault: false,
      backgroundMode: "environment", environmentIntensity: 1,
    });
  } catch (err) {
    if (err.status === 409 || /exist/i.test(err.message)) console.log(`    environment ${spec.id} already exists`);
    else throw err;
  }
  console.log(`    environment PUBLIC, hdr=${hdrAsset.key}`);
  return { id: spec.id, hdrKey: hdrAsset.key };
}

async function seedProduct(spec, dryRun) {
  console.log(`→ Product [DEMO] ${spec.name}`);
  if (dryRun) {
    console.log(`    [dry-run] upload ${spec.file}; POST /api/admin/products; PATCH draft; publish`);
    return { id: `dry-${spec.slug}`, modelAssetId: `dry-asset-${spec.slug}`, name: `[DEMO] ${spec.name}`, slug: spec.slug };
  }
  const filePath = path.join(ASSET_DIR, spec.file);
  const { materialNames, maxDim } = await readModelMeta(filePath);
  const asset = await uploadAsset(filePath, `models/demo-${spec.stem}.glb`);

  const created = await api("POST", "/api/admin/products", { name: `[DEMO] ${spec.name}`, modelAssetId: asset.id });
  const productId = created.id;

  const thumbnailAssetId = await generateModelThumbnail(asset.key, spec.stem);

  const config = buildProductConfig({ slug: spec.slug, description: spec.description, modelAssetId: asset.id, materialNames, envPreset: spec.envPreset, maxDim });
  config.name = `[DEMO] ${spec.name}`;
  if (thumbnailAssetId) config.thumbnailAssetId = thumbnailAssetId;
  await api("PATCH", `/api/admin/products/${productId}/draft`, { config });

  const check = await api("POST", `/api/admin/products/${productId}/validate`);
  if (!check.valid) {
    recordIssue("high", `product ${spec.slug}`, `validate failed: ${JSON.stringify(check.errors)}`);
    throw new Error(`Product ${spec.slug} did not validate; aborting publish`);
  }
  for (const w of check.warnings ?? []) recordIssue("info", `product ${spec.slug}`, `warning ${w.code}: ${w.message}`);

  await api("POST", `/api/admin/products/${productId}/publish`);
  console.log(`    published product ${productId} (slug ${spec.slug}, maxDim ${maxDim.toFixed(2)}m)`);
  return { id: productId, modelAssetId: asset.id, name: `[DEMO] ${spec.name}`, slug: spec.slug, thumbnailAssetId, maxDim };
}

async function seedShowroom(spec, products, envId, dryRun) {
  console.log(`→ Showroom [DEMO] ${spec.name}`);
  if (dryRun) { console.log(`    [dry-run] POST /api/admin/showrooms; PATCH draft (${spec.productSlugs.length} placements); publish`); return; }

  const chosen = spec.productSlugs.map((s) => products.find((p) => p.slug === s)).filter(Boolean);
  if (chosen.length === 0) { recordIssue("high", `showroom ${spec.name}`, "no linked products available"); return; }

  const created = await api("POST", "/api/admin/showrooms", { name: `[DEMO] ${spec.name}`, spaceType: spec.spaceType });
  const showroomId = created.id;
  const slug = created.slug;

  const TARGET_SIZE = 1.4; // metres — normalize every product to a coherent shelf size
  const r = Math.max(3.5, chosen.length * 0.9); // spread ring grows with product count
  const round2 = (n) => Math.round(n * 100) / 100;
  const placements = chosen.map((p, i) => {
    const angle = (i / chosen.length) * Math.PI * 2;
    const s = round2(TARGET_SIZE / (p.maxDim || 1));
    const px = round2(Math.cos(angle) * r);
    const pz = round2(Math.sin(angle) * r);
    return {
      id: `demo-pl-${i}`, localId: `demo-pl-${i}`,
      assetId: p.modelAssetId, linkedProductId: p.id,
      instanceLabel: p.name,
      position: [px, 0, pz],
      rotation: [0, round2(-angle), 0],
      scale: [s, s, s],
      visible: true, isInteractive: true, isRoomShell: false, displayOrder: i,
      focusCamera: { position: [round2(Math.cos(angle) * (r + 2.5)), 1.6, round2(Math.sin(angle) * (r + 2.5))], target: [px, 0.8, pz] },
    };
  });

  const config = buildShowroomConfig({ name: `[DEMO] ${spec.name}`, slug, spaceType: spec.spaceType, envId, placements });
  // Reuse the first linked product's rendered thumbnail as the showroom card image.
  const showroomThumb = chosen.find((p) => p.thumbnailAssetId)?.thumbnailAssetId ?? null;
  if (showroomThumb) config.thumbnailAssetId = showroomThumb;
  await api("PATCH", `/api/admin/showrooms/${showroomId}/draft`, { config });

  const check = await api("POST", `/api/admin/showrooms/${showroomId}/validate`);
  if (!check.valid) {
    recordIssue("high", `showroom ${spec.name}`, `validate failed: ${JSON.stringify(check.errors)}`);
    throw new Error(`Showroom ${spec.name} did not validate; aborting publish`);
  }
  for (const w of check.warnings ?? []) recordIssue("info", `showroom ${spec.name}`, `warning ${w.code}: ${w.message}`);

  await api("POST", `/api/admin/showrooms/${showroomId}/publish`);
  console.log(`    published showroom ${showroomId} (slug ${slug}, ${placements.length} placements)`);
}

// ── Cleanup ──────────────────────────────────────────────────────────────────
async function cleanup(dryRun) {
  console.log("Cleaning up all [DEMO] / demo- content...\n");

  // Showrooms: archive (if published/unlisted) then delete.
  const showrooms = await collectAdminListPages(
    ({ limit, offset }) => api("GET", `/api/admin/showrooms?limit=${limit}&offset=${offset}`),
    { endpoint: "showrooms" },
  );
  for (const s of showrooms.filter((x) => String(x.name).startsWith("[DEMO]"))) {
    if (dryRun) { console.log(`  [dry-run] delete showroom ${s.id} (${s.name})`); continue; }
    try {
      if (!["DRAFT", "ARCHIVED"].includes(s.status)) await api("POST", `/api/admin/showrooms/${s.id}/status`, { status: "ARCHIVED" });
      await api("DELETE", `/api/admin/showrooms/${s.id}`);
      console.log(`  deleted showroom ${s.name}`);
    } catch (err) { recordIssue("medium", "cleanup showroom", err.message); }
  }

  // Products: delete (frees model asset FK).
  const products = await collectAdminListPages(
    ({ limit, offset }) => api("GET", `/api/admin/products?limit=${limit}&offset=${offset}`),
    { endpoint: "products" },
  );
  for (const p of products.filter((x) => String(x.name).startsWith("[DEMO]"))) {
    if (dryRun) { console.log(`  [dry-run] delete product ${p.id} (${p.name})`); continue; }
    try { await api("DELETE", `/api/products/${p.id}`); console.log(`  deleted product ${p.name}`); }
    catch (err) { recordIssue("medium", "cleanup product", err.message); }
  }

  // Environments: delete non-default demo envs.
  const envs = await collectAdminListPages(
    ({ limit, offset }) => api("GET", `/api/admin/environments?limit=${limit}&offset=${offset}`),
    { endpoint: "environments" },
  );
  for (const e of envs.filter((x) => String(x.id).startsWith("demo-env-"))) {
    if (dryRun) { console.log(`  [dry-run] delete environment ${e.id}`); continue; }
    try { await api("DELETE", `/api/admin/environments/${e.id}`); console.log(`  deleted environment ${e.id}`); }
    catch (err) { recordIssue("medium", "cleanup environment", err.message); }
  }

  // Assets: soft-delete demo assets.
  for (const kind of ["MODEL", "HDR", "IMAGE"]) {
    const list = await collectAdminListPages(
      ({ limit, offset }) => api("GET", `/api/admin/assets?kind=${kind}&limit=${limit}&offset=${offset}`),
      { endpoint: `${kind} assets` },
    );
    for (const a of list.filter((x) => /^(models|environments|images)\/demo-/.test(x.key ?? ""))) {
      if (dryRun) { console.log(`  [dry-run] delete asset ${a.key}`); continue; }
      try { await api("DELETE", `/api/admin/assets/${a.id}`); console.log(`  deleted asset ${a.key}`); }
      catch (err) { recordIssue("low", "cleanup asset", `${a.key}: ${err.message}`); }
    }
  }
}

// ── Catalogs ─────────────────────────────────────────────────────────────────
const ENV_STUDIO = { id: "demo-env-studio", name: "[DEMO] Studio nhỏ", hdrFile: "hdr/studio_small_08_1k.hdr", stem: "studio-small-08" };

const PILOT_PRODUCTS = [
  { slug: "demo-boombox", stem: "boombox", name: "BoomBox", file: "models/boombox.glb", envPreset: "studio", description: "Loa di động cổ điển — mẫu trưng bày demo." },
  { slug: "demo-waterbottle", stem: "waterbottle", name: "Water Bottle", file: "models/waterbottle.glb", envPreset: "city", description: "Bình nước thể thao — mẫu trưng bày demo." },
];
const PILOT_SHOWROOMS = [
  { name: "Phòng trưng bày Pilot", spaceType: "INFINITE_STUDIO", productSlugs: ["demo-boombox", "demo-waterbottle"] },
];

// Full CC0 catalog (16 products from 14 distinct license-verified models; boombox
// and toycar each appear as two editions). stem must be unique per product (it
// keys the R2 model/thumbnail objects); file may repeat.
const FULL_PRODUCTS = [
  { slug: "demo-boombox", stem: "boombox", name: "BoomBox", file: "models/boombox.glb", envPreset: "studio", description: "Loa di động cổ điển với ăng-ten và nút PLAY." },
  { slug: "demo-boombox-night", stem: "boombox-night", name: "BoomBox Night Edition", file: "models/boombox.glb", envPreset: "night", description: "Phiên bản BoomBox tông tối, ánh sáng đêm." },
  { slug: "demo-waterbottle", stem: "waterbottle", name: "Water Bottle", file: "models/waterbottle.glb", envPreset: "city", description: "Bình nước thể thao vỏ kim loại." },
  { slug: "demo-avocado", stem: "avocado", name: "Trái Bơ", file: "models/avocado.glb", envPreset: "apartment", description: "Mô hình trái bơ chi tiết cao." },
  { slug: "demo-corset", stem: "corset", name: "Áo Corset", file: "models/corset.glb", envPreset: "studio", description: "Trang phục corset thời trang." },
  { slug: "demo-lantern", stem: "lantern", name: "Đèn Lồng", file: "models/lantern.glb", envPreset: "sunset", description: "Đèn lồng trang trí cổ điển." },
  { slug: "demo-fish", stem: "barramundifish", name: "Cá Chẽm", file: "models/barramundifish.glb", envPreset: "dawn", description: "Mô hình cá chẽm trang trí." },
  { slug: "demo-toycar", stem: "toycar", name: "Xe Đồ Chơi", file: "models/toycar.glb", envPreset: "warehouse", description: "Xe đồ chơi nhiều màu." },
  { slug: "demo-toycar-racing", stem: "toycar-racing", name: "Xe Đồ Chơi Racing", file: "models/toycar.glb", envPreset: "city", description: "Phiên bản đua của xe đồ chơi." },
  { slug: "demo-camera", stem: "antiquecamera", name: "Máy Ảnh Cổ", file: "models/antiquecamera.glb", envPreset: "lobby", description: "Máy ảnh cổ điển chi tiết cao." },
  { slug: "demo-fox", stem: "fox", name: "Cáo", file: "models/fox.glb", envPreset: "forest", description: "Mô hình cáo (có khung xương)." },
  { slug: "demo-vase", stem: "glassvaseflowers", name: "Bình Hoa Thủy Tinh", file: "models/glassvaseflowers.glb", envPreset: "apartment", description: "Bình thủy tinh cắm hoa." },
  { slug: "demo-dragon", stem: "dragon", name: "Rồng", file: "models/dragon.glb", envPreset: "night", description: "Tượng rồng vật liệu trong mờ." },
  { slug: "demo-teacup", stem: "teacup", name: "Tách Trà", file: "models/teacup.glb", envPreset: "studio", description: "Tách trà sứ mỏng." },
  { slug: "demo-basket", stem: "wickerbasket", name: "Giỏ Mây", file: "models/wickerbasket.glb", envPreset: "warehouse", description: "Giỏ đan mây phủ clearcoat." },
  { slug: "demo-carpaint", stem: "carpaint", name: "Mẫu Sơn Xe", file: "models/carpaint.glb", envPreset: "studio", description: "Mẫu vật liệu sơn xe clearcoat." },
];
const FULL_SHOWROOMS = [
  { name: "Điện Tử & Đồ Chơi", spaceType: "INFINITE_STUDIO", productSlugs: ["demo-boombox", "demo-boombox-night", "demo-toycar", "demo-toycar-racing"] },
  { name: "Trang Trí Nội Thất", spaceType: "BOUNDED_ROOM", productSlugs: ["demo-lantern", "demo-vase", "demo-dragon", "demo-fox"] },
  { name: "Nhà Bếp & Đồ Dùng", spaceType: "INFINITE_STUDIO", productSlugs: ["demo-avocado", "demo-teacup", "demo-basket", "demo-waterbottle"] },
  { name: "Thời Trang & Cổ Điển", spaceType: "BOUNDED_ROOM", productSlugs: ["demo-corset", "demo-camera"] },
  { name: "Bộ Sưu Tập Tổng Hợp", spaceType: "INFINITE_STUDIO", productSlugs: ["demo-boombox", "demo-avocado", "demo-lantern", "demo-toycar", "demo-fox", "demo-vase"] },
  { name: "Vật Liệu & Trưng Bày", spaceType: "INFINITE_STUDIO", productSlugs: ["demo-carpaint", "demo-fish", "demo-teacup"] },
];

// ── Main ─────────────────────────────────────────────────────────────────────
async function main(argv = process.argv.slice(2)) {
  const dryRun = argv.includes("--dry-run");
  const isClean = argv.includes("--clean");
  const isFull = argv.includes("--full");

  if (!ADMIN_USERNAME || !ADMIN_PASSWORD) { console.error("ADMIN_USERNAME and ADMIN_PASSWORD are required"); process.exitCode = 1; return; }
  console.log(`Backend: ${BACKEND_URL}`);
  console.log(`Mode:    ${isClean ? "CLEAN" : isFull ? "FULL" : "PILOT"}${dryRun ? " (dry-run)" : ""}\n`);

  if (isClean) { await cleanup(dryRun); printIssues(); return; }

  const products = isFull ? FULL_PRODUCTS : PILOT_PRODUCTS;
  const showrooms = isFull ? FULL_SHOWROOMS : PILOT_SHOWROOMS;

  const env = await ensureEnvironment(ENV_STUDIO, dryRun);
  const seeded = [];
  for (const spec of products) {
    try { seeded.push(await seedProduct(spec, dryRun)); }
    catch (err) { recordIssue("high", `product ${spec.slug}`, err.message); }
  }
  for (const spec of showrooms) {
    try { await seedShowroom(spec, seeded, env.id, dryRun); }
    catch (err) { recordIssue("high", `showroom ${spec.name}`, err.message); }
  }

  console.log(`\nDone. ${seeded.length}/${products.length} products seeded.`);
  printIssues();
}

function printIssues() {
  if (issues.length === 0) { console.log("\nNo issues recorded."); return; }
  console.log(`\n=== Issues recorded (${issues.length}) ===`);
  for (const i of issues) console.log(`[${i.severity}] ${i.where}: ${i.message}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => { console.error(err.stack ?? err.message); process.exitCode = 1; });
}
