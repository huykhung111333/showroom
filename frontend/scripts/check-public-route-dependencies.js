#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import process from "node:process";
import { validatePublicRouteIsolation } from "./bundleGraph.js";

const manifestPath = new URL("../dist/.vite/manifest.json", import.meta.url);
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
const errors = validatePublicRouteIsolation(manifest);

if (errors.length > 0) {
  for (const error of errors) console.error(`FAIL  ${error}`);
  process.exit(1);
}

console.log(
  "Public catalog static graph excludes Three/R3F/Drei; product and showroom viewers remain separate dynamic entries.",
);
