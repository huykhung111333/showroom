// X1 (DATA-002) old-data migration: advances `schemaVersion` on
// ProductDraft/ProductPublishedConfig/ShowroomDraft/ShowroomPublishedConfig
// rows below their current target. Write-time normalization only covers rows
// touched after a new writer ships; quiescent drafts and published snapshots
// otherwise stay on their prior version. This is a one-time, bounded-batch,
// dry-run-capable convergence step, not a permanent read-time cost.
//
// Missing, malformed, and below-target schema versions are selected with raw
// SQL because Prisma's JSON path filters cannot express this safely in one
// bounded query.
// The four table names below are fixed literals, never interpolated from
// input, so this carries no injection risk despite being raw SQL.
import { Prisma } from "@prisma/client";
import {
  PRODUCT_CONFIG_SCHEMA_VERSION,
  SHOWROOM_CONFIG_SCHEMA_VERSION,
  normalizeProductConfigSnapshot,
  normalizeShowroomConfigSnapshot,
} from "./configSnapshotVersioning.js";

export const BACKFILL_BATCH_LIMIT = 500;

const TARGETS = [
  { table: "ProductDraft", normalize: normalizeProductConfigSnapshot, targetVersion: PRODUCT_CONFIG_SCHEMA_VERSION },
  { table: "ProductPublishedConfig", normalize: normalizeProductConfigSnapshot, targetVersion: PRODUCT_CONFIG_SCHEMA_VERSION },
  { table: "ShowroomDraft", normalize: normalizeShowroomConfigSnapshot, targetVersion: SHOWROOM_CONFIG_SCHEMA_VERSION },
  { table: "ShowroomPublishedConfig", normalize: normalizeShowroomConfigSnapshot, targetVersion: SHOWROOM_CONFIG_SCHEMA_VERSION },
];

async function findOutdatedBatch(client, table, targetVersion, limit) {
  return client.$queryRaw(
    Prisma.sql`SELECT id, "configSnapshot"
      FROM ${Prisma.raw(`"${table}"`)}
      WHERE CASE
        WHEN COALESCE("configSnapshot"->>'schemaVersion', '') ~ '^[0-9]+$'
          THEN ("configSnapshot"->>'schemaVersion')::integer
        ELSE 0
      END < ${targetVersion}
      ORDER BY id ASC
      LIMIT ${limit}`,
  );
}

async function backfillTable(client, { table, normalize, targetVersion }, { limit, dryRun }) {
  const rows = await findOutdatedBatch(client, table, targetVersion, limit);
  const sampleIds = rows.slice(0, 5).map((row) => row.id);
  if (rows.length === 0 || dryRun) {
    return { scanned: rows.length, migrated: 0, sampleIds };
  }
  let migrated = 0;
  for (const row of rows) {
    const normalized = normalize(row.configSnapshot);
    await client.$executeRaw(
      Prisma.sql`UPDATE ${Prisma.raw(`"${table}"`)} SET "configSnapshot" = ${JSON.stringify(normalized)}::jsonb WHERE id = ${row.id}`,
    );
    migrated += 1;
  }
  return { scanned: rows.length, migrated, sampleIds };
}

export async function runConfigSnapshotBackfill({ client, limit = BACKFILL_BATCH_LIMIT, dryRun = true }) {
  const results = {};
  for (const target of TARGETS) {
    results[target.table] = await backfillTable(client, target, { limit, dryRun });
  }
  return results;
}
