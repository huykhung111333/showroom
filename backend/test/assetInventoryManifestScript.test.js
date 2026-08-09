import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";

import { parseArgs, resolveRuntimeBindings } from "../scripts/generateAssetInventoryManifest.js";

test("production manifest requires explicit read acknowledgement and an external output path", () => {
  const repositoryRoot = path.resolve(import.meta.dirname, "../..");
  const externalOutput = path.resolve(repositoryRoot, "../evidence/manifest.json");

  assert.throws(
    () => parseArgs(["--environment", "production", "--output", externalOutput], { repositoryRoot }),
    /allow-production-read/,
  );
  assert.throws(
    () => parseArgs([
      "--environment", "production",
      "--allow-production-read",
      "--output", externalOutput,
    ], { repositoryRoot }),
    /expected-database-fingerprint/,
  );
  assert.throws(
    () => parseArgs([
      "--environment", "production",
      "--allow-production-read",
      "--output", path.join(repositoryRoot, "manifest.json"),
    ], { repositoryRoot }),
    /outside the repository/,
  );

  const expectedBindings = [
    "--expected-database-fingerprint", `sha256:${"a".repeat(64)}`,
    "--expected-storage-fingerprint", `sha256:${"b".repeat(64)}`,
    "--expected-public-endpoint-fingerprint", `sha256:${"c".repeat(64)}`,
    "--expected-backend-revision", "backend-rev",
    "--expected-backend-deployment-epoch", `sha256:${"d".repeat(64)}`,
    "--expected-worker-revision", "worker-rev",
  ];
  const parsed = parseArgs([
    "--environment", "production",
    "--allow-production-read",
    "--output", externalOutput,
    ...expectedBindings,
  ], { repositoryRoot });
  assert.equal(parsed.environment, "production");
  assert.equal(parsed.outputPath, externalOutput);
  assert.equal(parsed.approvedRuntimeBindings.databaseFingerprint, `sha256:${"a".repeat(64)}`);
});

test("manifest generator rejects missing or relative output paths", () => {
  const repositoryRoot = path.resolve(import.meta.dirname, "../..");
  assert.throws(() => parseArgs(["--environment", "local"], { repositoryRoot }), /--output/);
  assert.throws(
    () => parseArgs(["--environment", "local", "--output", "manifest.json"], { repositoryRoot }),
    /absolute/,
  );
});

test("runtime bindings are credential-free and bind environment, database, storage, and revisions", () => {
  const bindings = resolveRuntimeBindings({
    SHOWROOM_ENVIRONMENT: "staging",
    DATABASE_URL: "postgresql://secret-user:secret-password@db.example:5432/showroom_staging?sslmode=require",
    STORAGE_PROVIDER: "r2",
    R2_ACCOUNT_ID: "account-id",
    R2_BUCKET_NAME: "showroom-staging-assets",
    R2_PUBLIC_BASE_URL: "https://showroom-staging-assets.example.workers.dev",
    RENDER_GIT_COMMIT: "backend-rev",
    ASSET_PRESIGN_DEPLOYMENT_EPOCH: "11111111-1111-4111-8111-111111111111",
    ASSET_WORKER_REVISION: "worker-rev",
    ASSET_DATABASE_GENERATION: "database-generation-one",
  }, "22222222-2222-4222-8222-222222222222");

  assert.equal(bindings.environment, "staging");
  assert.match(bindings.databaseFingerprint, /^sha256:[a-f0-9]{64}$/);
  assert.match(bindings.storageFingerprint, /^sha256:[a-f0-9]{64}$/);
  assert.match(bindings.publicEndpointFingerprint, /^sha256:[a-f0-9]{64}$/);
  assert.equal(bindings.backendRevision, "backend-rev");
  assert.match(bindings.backendDeploymentEpoch, /^sha256:[a-f0-9]{64}$/);
  assert.equal(bindings.workerRevision, "worker-rev");
  assert.doesNotMatch(JSON.stringify(bindings), /secret|account-id|showroom-staging-assets/);
});

test("database fingerprint requires and binds the persistent installation identity", () => {
  const env = {
    DATABASE_URL: "postgresql://user:secret@db.example/showroom?sslmode=require",
    ASSET_DATABASE_GENERATION: "database-generation-one",
  };
  assert.equal(resolveRuntimeBindings(env).databaseFingerprint, null);
  const first = resolveRuntimeBindings(env, "11111111-1111-4111-8111-111111111111");
  const second = resolveRuntimeBindings(env, "22222222-2222-4222-8222-222222222222");
  assert.match(first.databaseFingerprint, /^sha256:[a-f0-9]{64}$/);
  assert.notEqual(first.databaseFingerprint, second.databaseFingerprint);
  assert.notEqual(
    resolveRuntimeBindings(env, "11111111-1111-4111-8111-111111111111", "1").databaseFingerprint,
    resolveRuntimeBindings(env, "11111111-1111-4111-8111-111111111111", "2").databaseFingerprint,
  );
  assert.notEqual(
    first.databaseFingerprint,
    resolveRuntimeBindings({ ...env, ASSET_DATABASE_GENERATION: "database-generation-two" }, "11111111-1111-4111-8111-111111111111").databaseFingerprint,
  );
});

test("Render instance identity rotates the deployment epoch even at the same revision", () => {
  const base = {
    RENDER_GIT_COMMIT: "same-revision",
    ASSET_PRESIGN_DEPLOYMENT_EPOCH: "fallback-must-not-win",
  };
  const first = resolveRuntimeBindings({ ...base, RENDER_INSTANCE_ID: "instance-one" });
  const second = resolveRuntimeBindings({ ...base, RENDER_INSTANCE_ID: "instance-two" });
  assert.match(first.backendDeploymentEpoch, /^sha256:[a-f0-9]{64}$/);
  assert.notEqual(first.backendDeploymentEpoch, second.backendDeploymentEpoch);
});
