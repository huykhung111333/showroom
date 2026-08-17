#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import process from "node:process";
import { gzipSync } from "node:zlib";
import {
  INITIAL_PUBLIC_JS_GZIP_LIMIT_BYTES,
  validateInitialPublicJavaScript,
  validateProductViewerPostProcessingIsolation,
  validatePublicRouteIsolation,
  validateShowroomProductModalIsolation,
} from "./bundleGraph.js";

const manifestPath = new URL("../dist/.vite/manifest.json", import.meta.url);
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
const gzipSizesByFile = {};
for (const chunk of Object.values(manifest)) {
  if (!chunk.file?.endsWith(".js") || gzipSizesByFile[chunk.file]) continue;
  const assetUrl = new URL(`../dist/${chunk.file}`, import.meta.url);
  gzipSizesByFile[chunk.file] = gzipSync(await readFile(assetUrl)).byteLength;
}
const budget = validateInitialPublicJavaScript(manifest, gzipSizesByFile);
const errors = [
  ...validatePublicRouteIsolation(manifest),
  ...validateProductViewerPostProcessingIsolation(manifest),
  ...validateShowroomProductModalIsolation(manifest),
  ...budget.errors,
];

if (errors.length > 0) {
  for (const error of errors) console.error(`FAIL  ${error}`);
  process.exit(1);
}

console.log(
  "Public catalog static graph excludes Three/R3F/Drei; product modal rendering stays deferred from the showroom viewer.",
);
console.log(
  `Initial public JavaScript: ${(budget.totalBytes / 1024).toFixed(1)} KiB gzip / ${INITIAL_PUBLIC_JS_GZIP_LIMIT_BYTES / 1024} KiB.`,
);
