/**
 * Bundle size gate: fails if any JS chunk exceeds GZIP_LIMIT_BYTES, or if the
 * total JS+CSS eagerly loaded for the public catalog (`/`, `/products`,
 * `/showrooms`, before a viewer opens) exceeds INITIAL_ROUTE_BUDGET_BYTES
 * (PERF-001, PERF-002). Run after `vite build` with `build.manifest: true`.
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
const MANIFEST_PATH = new URL("../dist/.vite/manifest.json", import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1");
const GZIP_LIMIT_BYTES = 600 * 1024; // 600 KB per chunk
const INITIAL_ROUTE_BUDGET_BYTES = 250 * 1024; // 250 KB gzip for the public catalog shell
// Public catalog routes that must render without a 3D viewer boundary
// (PERF-001): the app-shell entry plus whichever route component actually
// mounts for `/`, `/products`, `/products/:id`, `/showrooms`, `/showrooms/:id`
// before a viewer is opened.
const INITIAL_ROUTE_ENTRIES = ["index.html", "src/public/PublicWebsite.jsx"];
const FORBIDDEN_CHUNK_PATTERN = /three-vendor|ProductViewerExperience|ShowroomV2Viewer/i;

async function gzipSize(filePath) {
  const content = readFileSync(filePath);
  const tmp = join(tmpdir(), `cb-${Date.now()}.gz`);
  await pipeline(Readable.from(content), createGzip(), createWriteStream(tmp));
  return statSync(tmp).size;
}

// Walks the Vite manifest's *static* `imports` graph only — `dynamicImports`
// (route-level `lazy()`/`import()` boundaries, e.g. the 3D viewers) are
// deliberately not followed, since those chunks are not loaded until a
// viewer is actually requested.
function resolveEagerFiles(manifest, entryKeys) {
  const visited = new Set();
  const files = new Map(); // file -> manifest key, for readable failure messages
  const stack = [...entryKeys];
  while (stack.length) {
    const key = stack.pop();
    if (visited.has(key)) continue;
    visited.add(key);
    const entry = manifest[key];
    if (!entry) throw new Error(`check-bundle: manifest is missing expected entry "${key}"`);
    if (entry.file?.endsWith(".js")) files.set(entry.file, key);
    for (const cssFile of entry.css ?? []) files.set(cssFile, key);
    for (const imp of entry.imports ?? []) stack.push(imp);
  }
  return files;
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
} else {
  console.log(`All ${files.length} chunks are within the ${GZIP_LIMIT_BYTES / 1024} KB gzip limit.`);
}

const manifest = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
const eagerFiles = resolveEagerFiles(manifest, INITIAL_ROUTE_ENTRIES);

const forbidden = [...eagerFiles.keys()].filter((file) => FORBIDDEN_CHUNK_PATTERN.test(file));
if (forbidden.length) {
  console.error(
    `\nFAIL  public catalog route statically pulls in a 3D viewer chunk (PERF-001): ${forbidden.join(", ")}`,
  );
  failed = true;
}

let initialRouteBytes = 0;
const initialRouteRows = [];
for (const [file] of eagerFiles) {
  const distRoot = new URL("../dist/", import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1");
  const fullPath = join(distRoot, file);
  // Gzip both JS and CSS — that is what actually crosses the network under
  // Vercel's default compression, and CSS here is large enough (~270 KB raw)
  // that measuring it uncompressed would badly overstate the real transfer.
  const size = /\.(js|css)$/.test(file) ? await gzipSize(fullPath) : statSync(fullPath).size;
  initialRouteBytes += size;
  initialRouteRows.push({ file, kb: (size / 1024).toFixed(1) });
}

console.log(`\nInitial public-catalog route (${INITIAL_ROUTE_ENTRIES.join(" + ")}):`);
for (const { file, kb } of initialRouteRows.sort((a, b) => a.file.localeCompare(b.file))) {
  console.log(`  ${file.padEnd(45)} ${kb} KB`);
}
const initialRouteKb = (initialRouteBytes / 1024).toFixed(1);
const budgetKb = (INITIAL_ROUTE_BUDGET_BYTES / 1024).toFixed(0);
if (initialRouteBytes > INITIAL_ROUTE_BUDGET_BYTES) {
  console.error(`\nFAIL  initial public-catalog route is ${initialRouteKb} KB gzip, over the ${budgetKb} KB budget (PERF-002)`);
  failed = true;
} else {
  console.log(`\nInitial public-catalog route: ${initialRouteKb} KB gzip (budget: ${budgetKb} KB).`);
}

if (failed) process.exit(1);
