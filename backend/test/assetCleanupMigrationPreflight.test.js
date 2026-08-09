import assert from "node:assert/strict";
import test from "node:test";
import {
  evaluateAssetCleanupMigrationState,
  HISTORICAL_COORDINATION_CHECKSUM,
  INTERIM_COORDINATION_CHECKSUM,
} from "../src/lib/assetCleanupMigrationPreflight.js";

const interimColumns = {
  candidateSetDigest: true,
  cleanupUnitIdentity: true,
  barrierBackendRevision: true,
  barrierAttestedAt: true,
};
const currentColumns = {
  ...interimColumns,
  backendRevision: true,
  backendDeploymentEpoch: true,
  databaseFingerprint: true,
  approvalValidUntil: true,
};

test("migration preflight accepts only known historical, interim, and current layouts", () => {
  assert.equal(evaluateAssetCleanupMigrationState({}).state, "PRE_COORDINATION");
  assert.equal(evaluateAssetCleanupMigrationState({
    coordinationChecksum: HISTORICAL_COORDINATION_CHECKSUM,
  }).state, "HISTORICAL_COORDINATION");
  assert.equal(evaluateAssetCleanupMigrationState({
    coordinationChecksum: INTERIM_COORDINATION_CHECKSUM,
    columns: interimColumns,
  }).state, "INTERIM_COORDINATION");
  assert.equal(evaluateAssetCleanupMigrationState({
    coordinationChecksum: INTERIM_COORDINATION_CHECKSUM,
    bindingApplied: true,
    columns: currentColumns,
  }).state, "CURRENT");
});

test("migration preflight rejects unknown checksum, schema drift, and existing operations", () => {
  assert.equal(evaluateAssetCleanupMigrationState({ coordinationChecksum: "unknown" }).code, "UNKNOWN_COORDINATION_CHECKSUM");
  assert.equal(evaluateAssetCleanupMigrationState({
    coordinationChecksum: HISTORICAL_COORDINATION_CHECKSUM,
    columns: interimColumns,
  }).code, "HISTORICAL_COORDINATION_SCHEMA_DRIFT");
  assert.equal(evaluateAssetCleanupMigrationState({ operationCount: 1 }).code, "PREEXISTING_CLEANUP_OPERATIONS");
});
