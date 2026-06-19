/**
 * Bundle size gate: fails if any JS chunk exceeds GZIP_LIMIT_BYTES.
 * Run after `vite build`.
 */
import process from "node:process";
import { readdirSync, statSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createGzip } from "node:zlib";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { createWriteStream } from "node:fs";
import { tmpdir } from "node:os";

const DIST_DIR = new URL("../dist/assets", import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1");
const GZIP_LIMIT_BYTES = 600 * 1024; // 600 KB

async function gzipSize(filePath) {
  const content = readFileSync(filePath);
  const tmp = join(tmpdir(), `cb-${Date.now()}.gz`);
  await pipeline(Readable.from(content), createGzip(), createWriteStream(tmp));
  return statSync(tmp).size;
}

const files = readdirSync(DIST_DIR).filter((f) => f.endsWith(".js"));
let failed = false;

for (const file of files.sort()) {
  const fullPath = join(DIST_DIR, file);
  const gz = await gzipSize(fullPath);
  const kb = (gz / 1024).toFixed(1);
  const over = gz > GZIP_LIMIT_BYTES;
  if (over) {
    console.error(`FAIL  ${file}  ${kb} KB gzip (limit: ${GZIP_LIMIT_BYTES / 1024} KB)`);
    failed = true;
  }
}

if (failed) {
  console.error("\nBundle gate FAILED — split large chunks with dynamic import()");
  process.exit(1);
} else {
  console.log(`All ${files.length} chunks are within the ${GZIP_LIMIT_BYTES / 1024} KB gzip limit.`);
}
