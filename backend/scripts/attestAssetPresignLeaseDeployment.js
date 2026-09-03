#!/usr/bin/env node
import "dotenv/config";

import { pathToFileURL } from "node:url";
import { attestAssetPresignLeaseDeployment } from "../src/lib/assetCleanupMaintenance.js";
import {
  resolveAssetRuntimeBindings,
  resolveAssetRuntimeBindingsFromDatabase,
} from "../src/lib/assetRuntimeBindings.js";

const ENVIRONMENTS = new Set(["local", "staging", "production"]);

export function parsePresignDeploymentAttestation(
  argv,
  env = process.env,
  bindings = resolveAssetRuntimeBindings(env),
) {
  if (!argv.includes("--confirm-presign-deployment")) {
    throw new Error("Attestation requires --confirm-presign-deployment");
  }
  const targetEnvironment = env.TARGET_ENVIRONMENT?.trim() ?? "";
  const runtimeEnvironment = env.SHOWROOM_ENVIRONMENT?.trim() ?? "";
  if (!ENVIRONMENTS.has(targetEnvironment) || targetEnvironment !== runtimeEnvironment) {
    throw new Error("Attestation requires matching TARGET_ENVIRONMENT and SHOWROOM_ENVIRONMENT");
  }
  const expectedRevision = readArg(argv, "--expected-backend-revision");
  const expectedDatabaseFingerprint = readArg(argv, "--expected-database-fingerprint");
  const expectedDeploymentEpoch = readArg(argv, "--expected-backend-deployment-epoch");
  const actualRevision = bindings.backendRevision ?? "";
  if (!/^[a-f0-9]{7,64}$/i.test(expectedRevision) || actualRevision !== expectedRevision) {
    throw new Error("Deployed backend revision does not match the approved revision");
  }
  if (!/^sha256:[a-f0-9]{64}$/.test(expectedDatabaseFingerprint)
    || bindings.databaseFingerprint !== expectedDatabaseFingerprint) {
    throw new Error("Connected database does not match the approved fingerprint");
  }
  if (!/^sha256:[a-f0-9]{64}$/.test(expectedDeploymentEpoch)
    || bindings.backendDeploymentEpoch !== expectedDeploymentEpoch) {
    throw new Error("Backend deployment epoch does not match the approved deployment");
  }
  if (targetEnvironment === "production"
    && (!argv.includes("--allow-production-attestation") || !argv.includes("--confirm-production-attestation"))) {
    throw new Error("Production attestation requires both production confirmations");
  }
  return {
    targetEnvironment,
    databaseFingerprint: bindings.databaseFingerprint,
    backendRevision: actualRevision,
    backendDeploymentEpoch: bindings.backendDeploymentEpoch,
  };
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const { default: prisma } = await import("../src/lib/prisma.js");
  try {
    const bindings = await resolveAssetRuntimeBindingsFromDatabase(prisma, env);
    const parsed = parsePresignDeploymentAttestation(argv, env, bindings);
    const barrier = await attestAssetPresignLeaseDeployment(prisma, {
      environment: parsed.targetEnvironment,
      databaseFingerprint: parsed.databaseFingerprint,
      backendRevision: parsed.backendRevision,
      backendDeploymentEpoch: parsed.backendDeploymentEpoch,
    });
    console.log(JSON.stringify({
      event: "asset_presign_deployment_attested",
      environment: parsed.targetEnvironment,
      databaseFingerprint: barrier.databaseFingerprint,
      backendRevision: barrier.backendRevision,
      backendDeploymentEpoch: barrier.backendDeploymentEpoch,
      attestedAt: barrier.attestedAt,
      cleanupNotBefore: barrier.notBefore,
    }));
  } finally {
    await prisma.$disconnect();
  }
}

function readArg(argv, name) {
  const inline = argv.find((item) => item.startsWith(`${name}=`));
  const index = argv.indexOf(name);
  const value = (inline ? inline.slice(name.length + 1) : index >= 0 ? argv[index + 1] : "")?.trim();
  if (!value) throw new Error(`Pass ${name}`);
  return value;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : "Presign deployment attestation failed");
    process.exitCode = 1;
  });
}
