#!/usr/bin/env node
import "dotenv/config";

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  resolveAssetRuntimeBindings,
  resolveAssetRuntimeBindingsFromDatabase,
} from "../src/lib/assetRuntimeBindings.js";

const ENVIRONMENTS = new Set(["local", "staging", "production"]);

export function parseArgs(argv, { repositoryRoot = path.resolve(import.meta.dirname, "../..") } = {}) {
  const environment = readArg(argv, "--environment");
  if (!ENVIRONMENTS.has(environment)) {
    throw new Error("Pass --environment local|staging|production explicitly");
  }
  if (environment === "production" && !argv.includes("--allow-production-read")) {
    throw new Error("Production manifest requires --allow-production-read");
  }

  const output = readArg(argv, "--output");
  if (!output) throw new Error("Pass an absolute --output path");
  if (!path.isAbsolute(output)) throw new Error("--output must be an absolute path");
  const outputPath = path.resolve(output);
  if (isWithin(repositoryRoot, outputPath)) {
    throw new Error("Production evidence output must stay outside the repository");
  }
  const approvedRuntimeBindings = environment === "local"
    ? null
    : {
        environment,
        databaseFingerprint: requireDigestArg(argv, "--expected-database-fingerprint"),
        storageFingerprint: requireDigestArg(argv, "--expected-storage-fingerprint"),
        publicEndpointFingerprint: requireDigestArg(argv, "--expected-public-endpoint-fingerprint"),
        backendRevision: requireArg(argv, "--expected-backend-revision"),
        backendDeploymentEpoch: requireDigestArg(argv, "--expected-backend-deployment-epoch"),
        workerRevision: requireArg(argv, "--expected-worker-revision"),
      };
  return { environment, outputPath, approvedRuntimeBindings };
}

export async function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  const [{ default: prisma }, { storageProvider }, { buildAssetInventoryManifest }, { computeInventoryDigest }] = await Promise.all([
    import("../src/lib/prisma.js"),
    import("../src/lib/storageProvider.js"),
    import("../src/lib/assetInventoryManifest.js"),
    import("../src/lib/assetCleanupApproval.js"),
  ]);

  try {
    const runtimeBindings = await resolveAssetRuntimeBindingsFromDatabase(prisma, process.env);
    const manifest = await buildAssetInventoryManifest({
      client: prisma,
      storage: storageProvider,
      runtimeBindings,
      approvedRuntimeBindings: options.approvedRuntimeBindings ?? runtimeBindings,
      expectedEnvironment: options.environment,
    });
    const body = `${JSON.stringify(manifest, null, 2)}\n`;
    const inventoryDigest = computeInventoryDigest(manifest);
    await mkdir(path.dirname(options.outputPath), { recursive: true });
    await writeFile(options.outputPath, body, { encoding: "utf8", flag: "wx", mode: 0o600 });
    process.stdout.write(`${JSON.stringify({
      event: "asset_inventory_manifest",
      environment: options.environment,
      complete: manifest.complete,
      blockers: manifest.blockers.map((blocker) => blocker.code),
      assetCount: manifest.sections.assets.length,
      uploadObjectCount: manifest.inventories.uploads.objectCount,
      rowlessStagingCount: manifest.sections.rowlessStagingObjects.length,
      outputPath: options.outputPath,
      inventoryDigest,
    }, null, 2)}\n`);
    if (!manifest.complete) process.exitCode = 2;
    return { manifest, inventoryDigest };
  } finally {
    await prisma.$disconnect();
  }
}

export function resolveRuntimeBindings(env, databaseInstallationId, databaseOid = "1") {
  return resolveAssetRuntimeBindings(env, { databaseInstallationId, databaseOid });
}

function requireArg(argv, name) {
  const value = readArg(argv, name)?.trim();
  if (!value) throw new Error(`Pass ${name}`);
  return value;
}

function requireDigestArg(argv, name) {
  const value = requireArg(argv, name);
  if (!/^sha256:[a-f0-9]{64}$/.test(value)) throw new Error(`${name} must be a sha256 digest`);
  return value;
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
    console.error(error instanceof Error ? error.message : "Asset inventory manifest failed");
    process.exitCode = 1;
  });
}
