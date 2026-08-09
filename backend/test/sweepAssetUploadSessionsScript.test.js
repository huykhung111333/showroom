import assert from "node:assert/strict";
import { test } from "node:test";

import { parseSweepExecution } from "../scripts/sweepAssetUploadSessions.js";
import { resolveRuntimeBindings } from "../scripts/generateAssetInventoryManifest.js";

const remoteEnv = {
  TARGET_ENVIRONMENT: "staging",
  SHOWROOM_ENVIRONMENT: "staging",
  DATABASE_URL: "postgresql://user:secret@staging-db.example/showroom?sslmode=require",
  STORAGE_PROVIDER: "r2",
  R2_ACCOUNT_ID: "account",
  R2_BUCKET_NAME: "showroom-staging-assets",
  R2_PUBLIC_BASE_URL: "https://staging-assets.example.workers.dev",
  RENDER_GIT_COMMIT: "backend-rev",
  ASSET_PRESIGN_DEPLOYMENT_EPOCH: "11111111-1111-4111-8111-111111111111",
  ASSET_WORKER_REVISION: "worker-rev",
  ASSET_DATABASE_GENERATION: "database-generation-one",
};
const installationId = "22222222-2222-4222-8222-222222222222";

function runtimeFor(env = remoteEnv) {
  return resolveRuntimeBindings(env, installationId);
}

function expectedArgs(env = remoteEnv) {
  const bindings = runtimeFor(env);
  return [
    "--execute",
    "--confirm-storage-cleanup",
    "--expected-database-fingerprint", bindings.databaseFingerprint,
    "--expected-storage-fingerprint", bindings.storageFingerprint,
    "--expected-public-endpoint-fingerprint", bindings.publicEndpointFingerprint,
    "--expected-backend-revision", bindings.backendRevision,
    "--expected-backend-deployment-epoch", bindings.backendDeploymentEpoch,
    "--expected-worker-revision", bindings.workerRevision,
  ];
}

test("remote sweep execution requires runtime environment and independently approved identity", () => {
  assert.throws(
    () => parseSweepExecution(expectedArgs(), { ...remoteEnv, SHOWROOM_ENVIRONMENT: "production" }, runtimeFor()),
    /matching TARGET_ENVIRONMENT/,
  );
  assert.throws(
    () => parseSweepExecution(expectedArgs().with(3, `sha256:${"f".repeat(64)}`), remoteEnv, runtimeFor()),
    /does not match approved/,
  );
  assert.equal(parseSweepExecution(expectedArgs(), remoteEnv, runtimeFor()).targetEnvironment, "staging");
});

test("production sweep requires both production confirmations", () => {
  const productionEnv = { ...remoteEnv, TARGET_ENVIRONMENT: "production", SHOWROOM_ENVIRONMENT: "production" };
  assert.throws(
    () => parseSweepExecution(expectedArgs(productionEnv), productionEnv, runtimeFor(productionEnv)),
    /allow-production-cleanup/,
  );
  const parsed = parseSweepExecution([
    ...expectedArgs(productionEnv),
    "--allow-production-cleanup",
    "--confirm-production-cleanup",
  ], productionEnv, runtimeFor(productionEnv));
  assert.equal(parsed.targetEnvironment, "production");
});
