#!/usr/bin/env node
import "dotenv/config";

import { pathToFileURL } from "node:url";
import pg from "pg";
import { evaluateAssetCleanupMigrationState } from "../src/lib/assetCleanupMigrationPreflight.js";

export async function checkAssetCleanupMigrationState(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) throw new Error("DATABASE_URL is required");
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    const registry = await client.query(`
      SELECT
        to_regclass('"_prisma_migrations"') IS NOT NULL AS migrations_table,
        to_regclass('"AssetCleanupOperation"') IS NOT NULL AS operation_table
    `);
    if (!registry.rows[0].migrations_table) {
      if (registry.rows[0].operation_table) {
        throw new Error("Asset cleanup migration preflight blocked: SCHEMA_WITHOUT_MIGRATION_REGISTRY");
      }
      const evaluation = evaluateAssetCleanupMigrationState({});
      return { ...evaluation, state: "EMPTY_DATABASE" };
    }
    const result = await client.query(`
      SELECT
        to_regclass('"AssetCleanupOperation"') IS NOT NULL AS operation_table,
        COALESCE((SELECT checksum FROM "_prisma_migrations" WHERE migration_name = '20260804155000_harden_asset_cleanup_coordination' AND finished_at IS NOT NULL), NULL) AS coordination_checksum,
        EXISTS(SELECT 1 FROM "_prisma_migrations" WHERE migration_name = '20260804156000_bind_asset_cleanup_approval' AND finished_at IS NOT NULL) AS binding_applied,
        EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name = 'AssetCleanupOperation' AND column_name = 'candidateSetDigest') AS candidate_set_digest,
        EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name = 'AssetCleanupCandidate' AND column_name = 'cleanupUnitIdentity') AS cleanup_unit_identity,
        EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name = 'AssetCleanupBarrier' AND column_name = 'backendRevision') AS barrier_backend_revision,
        EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name = 'AssetCleanupBarrier' AND column_name = 'attestedAt') AS barrier_attested_at,
        EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name = 'AssetCleanupOperation' AND column_name = 'backendRevision') AS backend_revision,
        EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name = 'AssetCleanupOperation' AND column_name = 'backendDeploymentEpoch') AS backend_deployment_epoch,
        EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name = 'AssetCleanupOperation' AND column_name = 'databaseFingerprint') AS database_fingerprint,
        EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name = 'AssetCleanupOperation' AND column_name = 'approvalValidUntil') AS approval_valid_until
    `);
    const row = result.rows[0];
    const operationCount = row.operation_table
      ? Number((await client.query('SELECT COUNT(*) AS count FROM "AssetCleanupOperation"')).rows[0].count)
      : 0;
    const evaluation = evaluateAssetCleanupMigrationState({
      coordinationChecksum: row.coordination_checksum,
      bindingApplied: row.binding_applied,
      operationCount,
      columns: {
        candidateSetDigest: row.candidate_set_digest,
        cleanupUnitIdentity: row.cleanup_unit_identity,
        barrierBackendRevision: row.barrier_backend_revision,
        barrierAttestedAt: row.barrier_attested_at,
        backendRevision: row.backend_revision,
        backendDeploymentEpoch: row.backend_deployment_epoch,
        databaseFingerprint: row.database_fingerprint,
        approvalValidUntil: row.approval_valid_until,
      },
    });
    if (!evaluation.ok) throw new Error(`Asset cleanup migration preflight blocked: ${evaluation.code}`);
    return evaluation;
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  checkAssetCleanupMigrationState()
    .then((result) => console.log(JSON.stringify({ event: "asset_cleanup_migration_preflight", ...result })))
    .catch((error) => {
      console.error(error instanceof Error ? error.message : "Asset cleanup migration preflight failed");
      process.exitCode = 1;
    });
}
