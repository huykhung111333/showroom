#!/usr/bin/env node
import "dotenv/config";

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ENVIRONMENTS = new Set(["local", "staging", "production"]);
const MAX_OBJECT_BYTES = 5 * 1024 * 1024 * 1024;
const INVENTORY_LIMITS = Object.freeze({
  maxObjects: 100_000,
  maxPages: 1_000,
  maxBytes: 1024 * 1024 * 1024 * 1024,
  maxElapsedMs: 300_000,
  pageSize: 1_000,
});

export function parseArgs(argv, { repositoryRoot = path.resolve(import.meta.dirname, "../..") } = {}) {
  const environment = readArg(argv, "--environment");
  if (!ENVIRONMENTS.has(environment)) {
    throw new Error("Pass --environment local|staging|production explicitly");
  }
  if (environment === "production" && !argv.includes("--allow-production-read")) {
    throw new Error("Production R2 manifest requires --allow-production-read");
  }
  const output = readArg(argv, "--output");
  if (!output) throw new Error("Pass an absolute --output path");
  if (!path.isAbsolute(output)) throw new Error("--output must be an absolute path");
  const outputPath = path.resolve(output);
  if (isWithin(repositoryRoot, outputPath)) {
    throw new Error("R2 evidence output must stay outside the repository");
  }
  return { environment, outputPath };
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const options = parseArgs(argv);
  if (env.SHOWROOM_ENVIRONMENT?.trim() !== options.environment) {
    throw new Error("SHOWROOM_ENVIRONMENT must match --environment");
  }
  if (env.STORAGE_PROVIDER?.trim() !== "r2") {
    throw new Error("R2 library manifest requires STORAGE_PROVIDER=r2");
  }
  const [{ storageProvider }, { collectR2LibrarySnapshot, R2_LIBRARY_MANAGED_PREFIXES }] = await Promise.all([
    import("../src/lib/storageProvider.js"),
    import("../src/lib/r2LibraryManifest.js"),
  ]);
  if (storageProvider.name !== "r2") throw new Error("R2 private storage credentials are required");

  const snapshot = await collectR2LibrarySnapshot({
    provider: storageProvider,
    prefixes: R2_LIBRARY_MANAGED_PREFIXES,
    maxObjectBytes: MAX_OBJECT_BYTES,
    inventoryLimits: INVENTORY_LIMITS,
  });
  const body = `${JSON.stringify(snapshot, null, 2)}\n`;
  await mkdir(path.dirname(options.outputPath), { recursive: true });
  await writeFile(options.outputPath, body, { encoding: "utf8", flag: "wx", mode: 0o600 });
  process.stdout.write(`${JSON.stringify({
    event: "r2_library_manifest",
    environment: options.environment,
    complete: snapshot.complete,
    prefixes: snapshot.prefixes,
    objectCount: snapshot.manifest.summary.objectCount,
    totalBytes: snapshot.manifest.summary.totalBytes,
    duplicateGroupCount: snapshot.manifest.exactDuplicateGroups.length,
    digest: snapshot.digest,
    outputPath: options.outputPath,
  }, null, 2)}\n`);
  return snapshot;
}

function readArg(argv, name) {
  const inline = argv.find((item) => item.startsWith(`${name}=`));
  if (inline) return inline.slice(name.length + 1);
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : null;
}

function isWithin(root, candidate) {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : "R2 library manifest failed");
    process.exitCode = 1;
  });
}
