// X1 (DATA-002) old-data migration: stamps `schemaVersion` onto
// ProductDraft/ProductPublishedConfig/ShowroomDraft/ShowroomPublishedConfig
// rows written before configSnapshotVersioning.js existed. Write-time
// stamping (productDraftService.js, showroomService.js) only covers rows
// touched *after* that change shipped; a quiescent draft that's never
// edited again, or a long-published snapshot nobody re-publishes, would
// otherwise stay unversioned forever. This is a one-time, bounded-batch,
// dry-run-capable convergence step — not a permanent read-time cost.
//
// "Missing schemaVersion" is expressed as raw SQL (`->>'schemaVersion' IS
// NULL`) rather than Prisma's JSON filter API: Prisma's JSON path filters
// are built for "does this path equal X", not the "path is absent"
// question this needs, and getting that subtly wrong against a JSONB
// column is exactly the kind of thing worth being explicit about instead.
// The four table names below are fixed literals, never interpolated from
// input, so this carries no injection risk despite being raw SQL.
import { Prisma } from "@prisma/client";
import { normalizeProductConfigSnapshot, normalizeShowroomConfigSnapshot } from "./configSnapshotVersioning.js";

export const BACKFILL_BATCH_LIMIT = 500;

const TARGETS = [
  { table: "ProductDraft", normalize: normalizeProductConfigSnapshot },
  { table: "ProductPublishedConfig", normalize: normalizeProductConfigSnapshot },
  { table: "ShowroomDraft", normalize: normalizeShowroomConfigSnapshot },
  { table: "ShowroomPublishedConfig", normalize: normalizeShowroomConfigSnapshot },
];

async function findUnversionedBatch(client, table, limit) {
  return client.$queryRaw(
    Prisma.sql`SELECT id, "configSnapshot" FROM ${Prisma.raw(`"${table}"`)} WHERE "configSnapshot"->>'schemaVersion' IS NULL ORDER BY id ASC LIMIT ${limit}`,
  );
}

async function backfillTable(client, { table, normalize }, { limit, dryRun }) {
  const rows = await findUnversionedBatch(client, table, limit);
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
