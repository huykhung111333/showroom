#!/usr/bin/env node
import "dotenv/config";

import { pathToFileURL } from "node:url";
import { resolveRuntimeBindings } from "./generateAssetInventoryManifest.js";
import { resolveAssetRuntimeBindingsFromDatabase } from "../src/lib/assetRuntimeBindings.js";

const ENVIRONMENTS = new Set(["local", "staging", "production"]);

export function parseSweepExecution(argv, env = process.env, runtimeBindings = resolveRuntimeBindings(env)) {
  const execute = argv.includes("--execute");
  const targetEnvironment = env.TARGET_ENVIRONMENT?.trim() ?? "";
  const runtimeEnvironment = env.SHOWROOM_ENVIRONMENT?.trim() ?? "";
  if (!execute) return { execute: false, targetEnvironment: targetEnvironment || "unspecified" };
  if (!argv.includes("--confirm-storage-cleanup")) {
    throw new Error("--execute requires --confirm-storage-cleanup");
  }
  if (!ENVIRONMENTS.has(targetEnvironment) || runtimeEnvironment !== targetEnvironment) {
    throw new Error("Execution requires matching TARGET_ENVIRONMENT and SHOWROOM_ENVIRONMENT");
  }
  if (!env.DATABASE_URL) throw new Error("--execute requires DATABASE_URL");
  const databaseUrl = new URL(env.DATABASE_URL);
  if (targetEnvironment === "local") {
    if (!["localhost", "127.0.0.1", "::1"].includes(databaseUrl.hostname)) {
      throw new Error("Local sweep refuses a non-local DATABASE_URL");
    }
  } else {
    const actual = runtimeBindings;
    const expected = {
      databaseFingerprint: requireDigestArg(argv, "--expected-database-fingerprint"),
      storageFingerprint: requireDigestArg(argv, "--expected-storage-fingerprint"),
      publicEndpointFingerprint: requireDigestArg(argv, "--expected-public-endpoint-fingerprint"),
      backendRevision: requireArg(argv, "--expected-backend-revision"),
      backendDeploymentEpoch: requireDigestArg(argv, "--expected-backend-deployment-epoch"),
      workerRevision: requireArg(argv, "--expected-worker-revision"),
    };
    if (Object.entries(expected).some(([key, value]) => actual[key] !== value)) {
      throw new Error("Runtime database/storage/deployment identity does not match approved values");
    }
  }
  if (targetEnvironment === "production"
    && (!argv.includes("--allow-production-cleanup") || !argv.includes("--confirm-production-cleanup"))) {
    throw new Error("Production sweep requires --allow-production-cleanup --confirm-production-cleanup");
  }
  return { execute: true, targetEnvironment };
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const [
    { default: prisma },
    { storageProvider },
    { runAssetUploadSessionSweep },
    { pruneExpiredAssetPresignLeases },
  ] = await Promise.all([
    import("../src/lib/prisma.js"),
    import("../src/lib/storageProvider.js"),
    import("../src/lib/assetUploadSessionSweeper.js"),
    import("../src/lib/assetCleanupMaintenance.js"),
  ]);

  try {
    const runtimeBindings = await resolveAssetRuntimeBindingsFromDatabase(prisma, env);
    const options = parseSweepExecution(argv, env, runtimeBindings);
    const result = await runAssetUploadSessionSweep({
      client: prisma,
      storage: storageProvider,
      dryRun: !options.execute,
    });
    const prunedPresignLeases = options.execute
      ? (await pruneExpiredAssetPresignLeases(prisma)).count
      : 0;
    const counts = summarize(result);
    console.log(JSON.stringify({
      event: "asset_upload_session_sweep",
      environment: options.targetEnvironment,
      provider: storageProvider.name,
      mode: options.execute ? "execute" : "dry-run",
      limit: result.limit,
      scanned: result.scanned,
      prunedPresignLeases,
      counts,
      sampleSessionIds: [...result.expiry, ...result.reconciliation].slice(0, 10).map((item) => item.id),
    }));
    if (counts.blocked > 0 || counts.recoveryRequired > 0) process.exitCode = 2;
  } finally {
    await prisma.$disconnect();
  }
}

function requireArg(argv, name) {
  const inline = argv.find((item) => item.startsWith(`${name}=`));
  const index = argv.indexOf(name);
  const value = (inline ? inline.slice(name.length + 1) : index >= 0 ? argv[index + 1] : "")?.trim();
  if (!value) throw new Error(`Pass ${name}`);
  return value;
}

function requireDigestArg(argv, name) {
  const value = requireArg(argv, name);
  if (!/^sha256:[a-f0-9]{64}$/.test(value)) throw new Error(`${name} must be a sha256 digest`);
  return value;
}

function summarize(result) {
  const counts = {
    expired: 0,
    wouldExpire: 0,
    deleted: 0,
    wouldDelete: 0,
    absenceVerified: 0,
    blocked: 0,
    recoveryRequired: 0,
    waiting: 0,
    skipped: 0,
  };
  for (const item of [...result.expiry, ...result.reconciliation]) {
    if (item.action === "expired") counts.expired += 1;
    else if (item.action === "would-expire") counts.wouldExpire += 1;
    else if (item.action === "deleted") counts.deleted += 1;
    else if (item.action === "would-delete") counts.wouldDelete += 1;
    else if (item.action === "absence-verified" || item.action === "would-verify-absence") counts.absenceVerified += 1;
    else if (item.action === "blocked") counts.blocked += 1;
    else if (item.action === "recovery-required") counts.recoveryRequired += 1;
    else if (item.action === "waiting" || item.action === "waiting-capability-expiry") counts.waiting += 1;
    else if (item.action === "skipped" || item.action === "stale-skip") counts.skipped += 1;
  }
  return counts;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : "Upload-session sweep failed");
    process.exitCode = 1;
  });
}
