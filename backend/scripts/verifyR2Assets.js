#!/usr/bin/env node
/**
 * verifyR2Assets.js
 *
 * Checks public accessibility of all READY assets in the showroom backend.
 * For each asset, it fetches the public URL and reports HTTP status, size, CORS,
 * and cache headers.
 *
 * Requires:
 *   ADMIN_USERNAME  — admin account username
 *   ADMIN_PASSWORD  — admin account password
 *   BACKEND_URL     — (optional) defaults to the Render staging URL
 *
 * Usage:
 *   ADMIN_USERNAME=admin ADMIN_PASSWORD=xxx node scripts/verifyR2Assets.js
 *   ADMIN_USERNAME=admin ADMIN_PASSWORD=xxx BACKEND_URL=http://localhost:4000 node scripts/verifyR2Assets.js
 */
import "dotenv/config";
import { pathToFileURL } from "node:url";
import { createAdminClient } from "../../scripts/lib/adminClient.js";
import { collectAdminListPages } from "../../scripts/lib/adminListEnvelope.js";

const BACKEND_URL = (process.env.BACKEND_URL ?? "https://showroom-api-gzdy.onrender.com").replace(/\/+$/, "");
const ADMIN_USERNAME = process.env.ADMIN_USERNAME;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;

async function checkUrl(publicUrl) {
  const start = Date.now();
  try {
    const res = await fetch(publicUrl, {
      method: "GET",
      headers: { Origin: "https://showroom-rho-inky.vercel.app" },
    });
    const ms = Date.now() - start;
    const corsHeader = res.headers.get("access-control-allow-origin") ?? "missing";
    const contentLength = res.headers.get("content-length");
    const etag = res.headers.get("etag");
    const cacheControl = res.headers.get("cache-control");
    return {
      status: res.status,
      ok: res.ok,
      ms,
      cors: corsHeader,
      contentLength: contentLength ? Number(contentLength) : null,
      etag: etag ? "present" : "missing",
      cacheControl: cacheControl ?? "missing",
    };
  } catch (err) {
    return { status: "ERR", ok: false, ms: Date.now() - start, error: err.message };
  }
}

function fmt(n) {
  if (n == null) return "-";
  if (n > 1_000_000) return `${(n / 1_000_000).toFixed(1)}MB`;
  if (n > 1_000) return `${(n / 1_000).toFixed(1)}KB`;
  return `${n}B`;
}

async function main() {
  if (!ADMIN_USERNAME || !ADMIN_PASSWORD) {
    console.error("Error: ADMIN_USERNAME and ADMIN_PASSWORD env vars are required");
    process.exitCode = 1;
    return;
  }

  const { adminFetch } = createAdminClient({ apiBase: BACKEND_URL, username: ADMIN_USERNAME, password: ADMIN_PASSWORD });

  console.log(`Backend: ${BACKEND_URL}\n`);

  let assets;
  try {
    assets = await collectAdminListPages(async ({ limit, offset }) => {
      const res = await adminFetch(`/api/admin/assets?limit=${limit}&offset=${offset}`);
      if (!res.ok) throw new Error(`GET /api/admin/assets returned ${res.status}`);
      return res.body;
    }, { endpoint: "assets" });
  } catch (err) {
    console.error(`Failed to fetch asset list: ${err.message}`);
    process.exitCode = 1;
    return;
  }

  console.log(`Found ${assets.length} asset(s) total\n`);

  const results = [];

  for (const asset of assets) {
    const publicUrl = asset.publicUrl;
    console.log(`Checking ${asset.key} [${asset.kind}/${asset.status}]`);
    console.log(`  URL: ${publicUrl}`);

    const check = await checkUrl(publicUrl);
    const row = {
      key: asset.key,
      kind: asset.kind,
      assetStatus: asset.status,
      httpStatus: check.status,
      ok: check.ok,
      ms: check.ms,
      cors: check.cors,
      size: check.contentLength ?? asset.sizeBytes,
      etag: check.etag,
      cacheControl: check.cacheControl,
      error: check.error ?? null,
    };
    results.push(row);

    const statusIcon = check.ok ? "✓" : "✗";
    console.log(`  ${statusIcon} HTTP ${check.status}  ${check.ms}ms  ${fmt(row.size)}  CORS:${check.cors}  ETag:${check.etag}`);
    if (check.error) console.log(`  Error: ${check.error}`);
    console.log("");
  }

  console.log("=== Summary ===");
  const header = ["Key", "Kind", "AssetStatus", "HTTP", "ms", "Size", "CORS", "Issue"];
  console.log(header.map((h) => h.padEnd(22)).join("  "));
  console.log("-".repeat(160));

  let failures = 0;
  for (const r of results) {
    const issues = [];
    if (!r.ok) issues.push(`HTTP ${r.httpStatus}`);
    if (r.cors === "missing") issues.push("no CORS");
    if (r.error) issues.push(r.error.slice(0, 40));

    console.log(
      [r.key, r.kind, r.assetStatus, String(r.httpStatus), `${r.ms}ms`, fmt(r.size), r.cors.slice(0, 20), issues.join("; ") || "OK"]
        .map((v) => String(v).padEnd(22))
        .join("  "),
    );
    if (issues.length > 0) failures++;
  }

  console.log(
    failures === 0
      ? `\nAll ${results.length} assets accessible ✓`
      : `\n${failures} / ${results.length} assets have issues`,
  );
  if (failures > 0) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
}
