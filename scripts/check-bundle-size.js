#!/usr/bin/env node
/**
 * check-bundle-size.js — Fails CI if any JS chunk exceeds the gzip size limit.
 *
 * Usage:
 *   node scripts/check-bundle-size.js <dist-dir> [--limit-kb=N]
 *
 * Defaults:
 *   dist-dir  : frontend/dist/assets
 *   limit-kb  : 500 (500 KB gzip = 512 000 bytes)
 */

import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { createGzip } from "node:zlib";
import path from "node:path";

const [, , distArg, limitArg] = process.argv;
const distDir = path.resolve(distArg ?? "frontend/dist/assets");
const limitKb = Number(limitArg?.replace("--limit-kb=", "") ?? 500);
const limitBytes = limitKb * 1024;

async function gzipSize(filePath) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const src = createReadStream(filePath);
    const gz = createGzip({ level: 9 });
    src.on("error", reject);
    gz.on("error", reject);
    gz.on("data", (chunk) => { size += chunk.length; });
    gz.on("end", () => resolve(size));
    src.pipe(gz);
  });
}

const entries = await readdir(distDir);
const jsFiles = [];
for (const entry of entries) {
  if (!entry.endsWith(".js")) continue;
  const full = path.join(distDir, entry);
  const s = await stat(full);
  if (s.isFile()) jsFiles.push(full);
}

if (jsFiles.length === 0) {
  console.error(`check-bundle-size: no .js files found in ${distDir}`);
  process.exit(1);
}

let failed = false;
const rows = [];
for (const file of jsFiles.sort()) {
  const gz = await gzipSize(file);
  const kb = (gz / 1024).toFixed(1);
  const over = gz > limitBytes;
  rows.push({ name: path.basename(file), kb, over });
  if (over) failed = true;
}

const col1 = Math.max(...rows.map((r) => r.name.length), 10);
console.log(`Bundle size check  (limit: ${limitKb} KB gzip)`);
console.log(`${"Chunk".padEnd(col1)}  Gzip KB  Status`);
console.log("-".repeat(col1 + 20));
for (const { name, kb, over } of rows) {
  const status = over ? `OVER (limit ${limitKb} KB)` : "ok";
  console.log(`${name.padEnd(col1)}  ${String(kb).padStart(7)}  ${status}`);
}

if (failed) {
  console.error(`\ncheck-bundle-size: one or more chunks exceed ${limitKb} KB gzip`);
  process.exit(1);
}
console.log(`\nAll chunks within ${limitKb} KB gzip limit.`);
