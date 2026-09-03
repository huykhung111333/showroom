import assert from "node:assert/strict";
import test from "node:test";
import {
  CLEANUP_MIGRATION_CHECKSUMS,
  evaluateAssetCleanupMigrationState,
} from "../src/lib/assetCleanupMigrationPreflight.js";

const interimColumns = {
  candidateSetDigest: "text:not-null:no-default",
  cleanupUnitIdentity: "text:not-null:no-default",
  barrierBackendRevision: "text:nullable:no-default",
  barrierAttestedAt: "timestamp without time zone:nullable:no-default",
};
const boundColumns = {
  ...interimColumns,
  backendRevision: "text:not-null:no-default",
  backendDeploymentEpoch: "text:not-null:no-default",
  databaseFingerprint: "text:not-null:no-default",
  approvalValidUntil: "timestamp without time zone:not-null:no-default",
  barrierEnvironment: "text:nullable:no-default",
  barrierDatabaseFingerprint: "text:nullable:no-default",
  barrierBackendDeploymentEpoch: "text:nullable:no-default",
};

test("migration preflight accepts only recognized ordered cleanup states", () => {
  assert.equal(evaluateAssetCleanupMigrationState({}).state, "PRE_COORDINATION");
  assert.equal(evaluateAssetCleanupMigrationState({
    checksums: { coordination: CLEANUP_MIGRATION_CHECKSUMS.historicalCoordination },
  }).state, "HISTORICAL_COORDINATION");
  assert.equal(evaluateAssetCleanupMigrationState({
    checksums: { coordination: CLEANUP_MIGRATION_CHECKSUMS.interimCoordination },
    columns: interimColumns,
  }).state, "INTERIM_COORDINATION");
  assert.equal(evaluateAssetCleanupMigrationState({
    checksums: {
      preflight: CLEANUP_MIGRATION_CHECKSUMS.preflight,
      coordination: CLEANUP_MIGRATION_CHECKSUMS.historicalCoordination,
    },
    temporaryFencePresent: true,
  }).state, "FENCED_HISTORICAL_COORDINATION");
  assert.equal(evaluateAssetCleanupMigrationState({
    checksums: {
      preflight: CLEANUP_MIGRATION_CHECKSUMS.preflight,
      coordination: CLEANUP_MIGRATION_CHECKSUMS.historicalCoordination,
      binding: CLEANUP_MIGRATION_CHECKSUMS.binding,
    },
    columns: boundColumns,
  }).state, "BOUND_COORDINATION");
  assert.equal(evaluateAssetCleanupMigrationState({
    checksums: {
      preflight: CLEANUP_MIGRATION_CHECKSUMS.preflight,
      coordination: CLEANUP_MIGRATION_CHECKSUMS.interimCoordination,
      binding: CLEANUP_MIGRATION_CHECKSUMS.binding,
      runtimeIdentity: CLEANUP_MIGRATION_CHECKSUMS.runtimeIdentity,
    },
    columns: boundColumns,
    runtimeIdentityContract: true,
  }).state, "CURRENT");
  assert.equal(evaluateAssetCleanupMigrationState({
    checksums: {
      preflight: CLEANUP_MIGRATION_CHECKSUMS.preflight,
      coordination: CLEANUP_MIGRATION_CHECKSUMS.historicalCoordination,
      binding: CLEANUP_MIGRATION_CHECKSUMS.binding,
      runtimeIdentity: CLEANUP_MIGRATION_CHECKSUMS.runtimeIdentity,
    },
    columns: boundColumns,
    operationCount: 3,
    runtimeIdentityContract: true,
  }).state, "CURRENT");
});

test("migration preflight rejects every cleanup checksum and ordering drift", () => {
  for (const name of ["preflight", "coordination", "binding", "runtimeIdentity"]) {
    assert.match(evaluateAssetCleanupMigrationState({
      checksums: { [name]: "unknown" },
    }).code, /^UNKNOWN_/);
  }
  assert.equal(evaluateAssetCleanupMigrationState({
    checksums: {
      coordination: CLEANUP_MIGRATION_CHECKSUMS.historicalCoordination,
      binding: CLEANUP_MIGRATION_CHECKSUMS.binding,
    },
    columns: boundColumns,
  }).code, "BINDING_WITHOUT_PREFLIGHT");
  assert.equal(evaluateAssetCleanupMigrationState({ operationCount: 1 }).code, "PREEXISTING_CLEANUP_OPERATIONS");
});

test("migration preflight rejects type, nullability, fence, and runtime identity drift", () => {
  assert.equal(evaluateAssetCleanupMigrationState({
    checksums: { coordination: CLEANUP_MIGRATION_CHECKSUMS.interimCoordination },
    columns: { ...interimColumns, candidateSetDigest: "text:nullable:no-default" },
  }).code, "COORDINATION_SCHEMA_DRIFT");
  assert.equal(evaluateAssetCleanupMigrationState({
    checksums: { preflight: CLEANUP_MIGRATION_CHECKSUMS.preflight },
  }).code, "PREFLIGHT_FENCE_MISSING");
  assert.equal(evaluateAssetCleanupMigrationState({
    checksums: {
      preflight: CLEANUP_MIGRATION_CHECKSUMS.preflight,
      coordination: CLEANUP_MIGRATION_CHECKSUMS.historicalCoordination,
      binding: CLEANUP_MIGRATION_CHECKSUMS.binding,
      runtimeIdentity: CLEANUP_MIGRATION_CHECKSUMS.runtimeIdentity,
    },
    columns: boundColumns,
  }).code, "RUNTIME_IDENTITY_SCHEMA_DRIFT");
});
