#!/usr/bin/env node
/**
 * importR2Products.js
 *
 * Registers the 7 GLB files already in R2 as Asset + Product records
 * in the showroom backend and publishes them.
 *
 * Requires:
 *   ADMIN_USERNAME  — admin username or email
 *   ADMIN_PASSWORD  — admin password
 *   BACKEND_URL     — (optional) defaults to the Render staging URL
 *
 * Flags:
 *   --dry-run       — print planned operations without calling the API
 *   --skip-publish  — create products but leave them as DRAFT
 *
 * Usage:
 *   ADMIN_USERNAME=admin ADMIN_PASSWORD=... node scripts/importR2Products.js
 *   ADMIN_USERNAME=admin ADMIN_PASSWORD=... BACKEND_URL=http://localhost:4000 node scripts/importR2Products.js --dry-run
 */
import "dotenv/config";
import { pathToFileURL } from "node:url";
import { createAdminClient } from "../../scripts/lib/adminClient.js";
import { readAdminListEnvelope } from "../../scripts/lib/adminListEnvelope.js";

const BACKEND_URL = (process.env.BACKEND_URL ?? "https://showroom-api-gzdy.onrender.com").replace(/\/+$/, "");
const ADMIN_USERNAME = process.env.ADMIN_USERNAME;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;

// Canonical key format: models/{productId}.glb
// Files must exist in R2 at these paths before running this script.
const PRODUCTS = [
  { id: "binh-hoa",     name: "Bình Hoa",      key: "models/binh-hoa.glb"     },
  { id: "bo-ban-ghe-5", name: "Bộ Bàn Ghế 5",  key: "models/bo-ban-ghe-5.glb" },
  { id: "chau-cay",     name: "Chậu Cây",       key: "models/chau-cay.glb"     },
  { id: "decol-1",      name: "Décol 1",         key: "models/decol-1.glb"      },
  { id: "ghe-ne-1",     name: "Ghế Nệ 1",       key: "models/ghe-ne-1.glb"     },
  { id: "studio-2",     name: "Studio 2",        key: "models/studio-2.glb"     },
  { id: "tu-nhac",      name: "Tủ Nhạc",         key: "models/tu-nhac.glb"      },
];

function stubConfig(pid) {
  const colorId    = `${pid}-color-default`;
  const materialId = `${pid}-mat-default`;
  const hotspotId  = `${pid}-hotspot-1`;
  const stepId     = `${pid}-step-1`;
  return {
    defaultColorId:    colorId,
    defaultMaterialId: materialId,
    colors: [
      { id: colorId, label: "Mặc định", preserveOriginal: true },
    ],
    materials: [
      { id: materialId, label: "Mặc định", preserveOriginal: true },
    ],
    hotspots: [
      {
        id: hotspotId,
        title: "Điểm tham quan",
        description: "",
        markerPosition:  [0, 0.5, 0],
        cameraPosition:  [0, 1.5, 3],
        target:          [0, 0.5, 0],
      },
    ],
    tourSteps: [
      {
        id: stepId,
        order: 0,
        hotspotId,
        title: "Giới thiệu",
        description: "",
        cameraPosition: [0, 1.5, 3],
        target:         [0, 0.5, 0],
        duration: 3,
      },
    ],
  };
}

let _adminFetch;
function getAdminFetch() {
  if (!_adminFetch) {
    _adminFetch = createAdminClient({ apiBase: BACKEND_URL, username: ADMIN_USERNAME, password: ADMIN_PASSWORD }).adminFetch;
  }
  return _adminFetch;
}

async function api(method, path, body) {
  const res = await getAdminFetch()(path, { method, body: body ? JSON.stringify(body) : undefined });
  return { ok: res.ok, status: res.status, json: res.body };
}

async function ensureAsset(key, dryRun) {
  if (dryRun) {
    console.log(`    [dry-run] POST /api/admin/assets { key: "${key}", kind: "MODEL" }`);
    return { id: `dry-${key}`, status: "PENDING" };
  }

  const create = await api("POST", "/api/admin/assets", { key, kind: "MODEL" });
  if (create.ok) {
    console.log(`    Created asset ${create.json.id} (${key})`);
    return create.json;
  }
  if (create.status === 409 || (create.json?.message ?? "").includes("already exists")) {
    const list = await api("GET", `/api/admin/assets?kind=MODEL&q=${encodeURIComponent(key)}&limit=100&offset=0`, null);
    if (list.ok) {
      const existing = readAdminListEnvelope(list.json, "asset lookup").data.find((a) => a.key === key);
      if (existing) {
        console.log(`    Asset already exists: ${existing.id} status=${existing.status}`);
        return existing;
      }
    }
  }
  throw new Error(`Asset create failed (${create.status}): ${create.json?.message ?? "unknown"}`);
}

async function validateAsset(assetId, dryRun) {
  if (dryRun) {
    console.log(`    [dry-run] POST /api/admin/assets/${assetId}/validate`);
    return { status: "READY" };
  }
  const res = await api("POST", `/api/admin/assets/${encodeURIComponent(assetId)}/validate`, null);
  if (res.ok) {
    console.log(`    Validated asset → status=${res.json.status}`);
    return res.json;
  }
  throw new Error(`Asset validate failed (${res.status}): ${res.json?.message ?? "unknown"}`);
}

async function ensureProduct(pid, name, key, config, dryRun) {
  if (dryRun) {
    console.log(`    [dry-run] POST /api/products/with-config { id: "${pid}", name: "${name}", modelUrl: "${key}", ... }`);
    return { id: pid, status: "DRAFT" };
  }

  const payload = { id: pid, name, modelUrl: key, ...config };
  const create = await api("POST", "/api/products/with-config", payload);
  if (create.ok) {
    console.log(`    Created product ${create.json.id}`);
    return create.json;
  }
  if (create.status === 409 || (create.json?.message ?? "").toLowerCase().includes("unique")) {
    const list = await api("GET", `/api/admin/products?q=${encodeURIComponent(pid)}&limit=100&offset=0`);
    if (list.ok) {
      const existing = readAdminListEnvelope(list.json, "product lookup").data.find((p) => p.id === pid);
      if (existing) {
        console.log(`    Product already exists: ${existing.id} status=${existing.status}`);
        return existing;
      }
    }
  }
  throw new Error(`Product create failed (${create.status}): ${create.json?.message ?? "unknown"}`);
}

async function publishProduct(pid, dryRun) {
  if (dryRun) {
    console.log(`    [dry-run] PATCH /api/admin/products/${pid}/publish`);
    return { status: "PUBLISHED" };
  }
  const res = await api("PATCH", `/api/admin/products/${encodeURIComponent(pid)}/publish`, null);
  if (res.ok) {
    console.log(`    Published product ${res.json.id}`);
    return res.json;
  }
  if (res.status === 400) {
    console.warn(`    Cannot publish (${res.json?.message})`);
    return null;
  }
  throw new Error(`Publish failed (${res.status}): ${res.json?.message ?? "unknown"}`);
}

async function main(argv = process.argv.slice(2)) {
  const dryRun = argv.includes("--dry-run");
  const skipPublish = argv.includes("--skip-publish");

  if (!ADMIN_USERNAME || !ADMIN_PASSWORD) {
    console.error("Error: ADMIN_USERNAME and ADMIN_PASSWORD env vars are required");
    process.exitCode = 1;
    return;
  }

  console.log(`Backend:  ${BACKEND_URL}`);
  console.log(`Dry run:  ${dryRun}`);
  console.log(`Products: ${PRODUCTS.length}`);
  console.log("");

  const results = [];

  for (const { id: pid, name, key } of PRODUCTS) {
    console.log(`→ ${name} (${key})`);
    const result = { pid, name, key, assetStatus: null, productStatus: null, error: null };
    try {
      const asset = await ensureAsset(key, dryRun);
      const validated = asset.status === "READY" ? asset : await validateAsset(asset.id, dryRun);
      result.assetStatus = validated.status;

      if (validated.status !== "READY") {
        console.warn(`    Asset not READY (${validated.status}), skipping product creation`);
        result.error = `Asset ${validated.status}`;
        results.push(result);
        continue;
      }

      const product = await ensureProduct(pid, name, key, stubConfig(pid), dryRun);
      result.productStatus = product.status;

      if (!skipPublish && product.status !== "PUBLISHED") {
        const published = await publishProduct(pid, dryRun);
        if (published) result.productStatus = published.status;
      }
    } catch (err) {
      console.error(`    ERROR: ${err.message}`);
      result.error = err.message;
    }
    results.push(result);
    console.log("");
  }

  console.log("=== Results ===");
  console.log(
    ["Product", "Key", "Asset", "Status", "Error"]
      .map((h) => h.padEnd(20))
      .join("  "),
  );
  console.log("-".repeat(100));
  for (const r of results) {
    console.log(
      [r.name, r.key, r.assetStatus ?? "-", r.productStatus ?? "-", r.error ?? "OK"]
        .map((v) => String(v).padEnd(20))
        .join("  "),
    );
  }

  const failed = results.filter((r) => r.error);
  if (failed.length > 0) {
    console.log(`\n${failed.length} product(s) failed.`);
    process.exitCode = 1;
  } else {
    console.log(`\nAll ${results.length} products processed successfully.`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
}
