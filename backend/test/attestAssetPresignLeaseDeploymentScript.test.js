import assert from "node:assert/strict";
import test from "node:test";
import { parsePresignDeploymentAttestation } from "../scripts/attestAssetPresignLeaseDeployment.js";

const revision = "abcdef1234567";
const stagingEnv = {
  TARGET_ENVIRONMENT: "staging",
  SHOWROOM_ENVIRONMENT: "staging",
  RENDER_GIT_COMMIT: revision,
};

test("presign deployment attestation binds environment and deployed revision", () => {
  assert.deepEqual(parsePresignDeploymentAttestation([
    "--confirm-presign-deployment",
    `--expected-backend-revision=${revision}`,
  ], stagingEnv), { targetEnvironment: "staging", backendRevision: revision });
  assert.throws(
    () => parsePresignDeploymentAttestation([
      "--confirm-presign-deployment",
      "--expected-backend-revision=1111111",
    ], stagingEnv),
    /does not match/,
  );
});

test("production attestation requires two additional confirmations", () => {
  const productionEnv = { ...stagingEnv, TARGET_ENVIRONMENT: "production", SHOWROOM_ENVIRONMENT: "production" };
  assert.throws(
    () => parsePresignDeploymentAttestation([
      "--confirm-presign-deployment",
      `--expected-backend-revision=${revision}`,
    ], productionEnv),
    /both production confirmations/,
  );
  assert.equal(parsePresignDeploymentAttestation([
    "--confirm-presign-deployment",
    "--allow-production-attestation",
    "--confirm-production-attestation",
    `--expected-backend-revision=${revision}`,
  ], productionEnv).backendRevision, revision);
});
