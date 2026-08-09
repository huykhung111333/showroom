import assert from "node:assert/strict";
import test from "node:test";
import { parsePresignDeploymentAttestation } from "../scripts/attestAssetPresignLeaseDeployment.js";
import { resolveRuntimeBindings } from "../scripts/generateAssetInventoryManifest.js";

const revision = "abcdef1234567";
const deploymentNonce = "11111111-1111-4111-8111-111111111111";
const stagingEnv = {
  TARGET_ENVIRONMENT: "staging",
  SHOWROOM_ENVIRONMENT: "staging",
  RENDER_GIT_COMMIT: revision,
  ASSET_PRESIGN_DEPLOYMENT_EPOCH: deploymentNonce,
  DATABASE_URL: "postgresql://user:secret@staging-db.example/showroom?sslmode=require",
};
const databaseFingerprint = resolveRuntimeBindings(stagingEnv).databaseFingerprint;
const deploymentEpoch = resolveRuntimeBindings(stagingEnv).backendDeploymentEpoch;
const approvedArgs = [
  `--expected-backend-revision=${revision}`,
  `--expected-backend-deployment-epoch=${deploymentEpoch}`,
  `--expected-database-fingerprint=${databaseFingerprint}`,
];

test("presign deployment attestation binds environment and deployed revision", () => {
  assert.deepEqual(parsePresignDeploymentAttestation([
    "--confirm-presign-deployment",
    ...approvedArgs,
  ], stagingEnv), {
    targetEnvironment: "staging",
    databaseFingerprint,
    backendRevision: revision,
    backendDeploymentEpoch: deploymentEpoch,
  });
  assert.throws(
    () => parsePresignDeploymentAttestation([
      "--confirm-presign-deployment",
      "--expected-backend-revision=1111111",
      `--expected-backend-deployment-epoch=${deploymentEpoch}`,
      `--expected-database-fingerprint=${databaseFingerprint}`,
    ], stagingEnv),
    /does not match/,
  );
  assert.throws(
    () => parsePresignDeploymentAttestation([
      "--confirm-presign-deployment",
      ...approvedArgs.with(1, `--expected-backend-deployment-epoch=sha256:${"f".repeat(64)}`),
    ], stagingEnv),
    /deployment epoch does not match/,
  );
  assert.throws(
    () => parsePresignDeploymentAttestation([
      "--confirm-presign-deployment",
      ...approvedArgs.with(2, `--expected-database-fingerprint=sha256:${"f".repeat(64)}`),
    ], stagingEnv),
    /database does not match/,
  );
});

test("production attestation requires two additional confirmations", () => {
  const productionEnv = { ...stagingEnv, TARGET_ENVIRONMENT: "production", SHOWROOM_ENVIRONMENT: "production" };
  assert.throws(
    () => parsePresignDeploymentAttestation([
      "--confirm-presign-deployment",
      ...approvedArgs,
    ], productionEnv),
    /both production confirmations/,
  );
  assert.equal(parsePresignDeploymentAttestation([
    "--confirm-presign-deployment",
    "--allow-production-attestation",
    "--confirm-production-attestation",
    ...approvedArgs,
  ], productionEnv).backendRevision, revision);
});
