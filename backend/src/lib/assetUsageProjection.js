// X2 (DATA-001): a queryable AssetUsage projection, idempotent backfill,
// and reconciliation, built on top of the existing reference-computation
// logic in assetService.js (assetReferenceInclude + buildExtraAssetReferenceMap)
// rather than reinventing "what counts as usage". This does NOT replace
// assetService.js's assertAssetCanBeDeleted as the deletion-blocking
// authority — that stays the always-fresh live scan it already is, so
// deletion safety never depends on the projection being in sync. The
// projection exists to make usage queryable (e.g. "what does asset X
// reference, without scanning every draft/published row") and to give
// reconciliation something durable to compare against; wiring it in as the
// deletion authority is a separate, later, "guarded rollout" step.
import prisma from "./prisma.js";
import { assetReferenceInclude, buildExtraAssetReferenceMap } from "./assetService.js";

// (Prisma relation key on Asset, AssetUsage.refType). refType values reuse
// exactly the vocabulary assetService.js's serializeAsset `referencedBy`
// already uses, so a projection row and a live-scan reference describe the
// same fact the same way.
const RELATION_TYPES = [
  ["modelProducts", "PRODUCT_MODEL"],
  ["productThumbnails", "PRODUCT_THUMBNAIL"],
  ["hdrEnvironments", "ENVIRONMENT_HDR"],
  ["showroomThumbnails", "SHOWROOM_THUMBNAIL"],
  ["showroomPlacements", "SHOWROOM_PLACEMENT"],
  ["showroomTemplates", "SHOWROOM_TEMPLATE_MODEL"],
  ["showroomTemplateThumbnails", "SHOWROOM_TEMPLATE_THUMBNAIL"],
  ["releaseNoteImages", "RELEASE_NOTE_IMAGE"],
  ["previewSourceJobs", "PREVIEW_SOURCE"],
  ["previewOutputJobs", "PREVIEW_OUTPUT"],
];

function labelFor(item) {
  return item.name ?? item.instanceLabel ?? item.showroomId ?? null;
}

function rowKey(row) {
  return `${row.assetId}\u0000${row.refType}\u0000${row.refId}`;
}

function dedupeRows(rows) {
  const seen = new Set();
  const result = [];
  for (const row of rows) {
    const key = rowKey(row);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(row);
  }
  return result;
}

// The full, current set of `{assetId, refType, refId, refLabel}` usage
// facts. Covers every reference `assertAssetCanBeDeleted` already checks —
// real relational FKs (Product/Environment/Showroom/ShowroomTemplate model
// and thumbnail assets, showroom placements, preview outputs) plus
// JSON-embedded references with no FK of their own (gallery items, a
// draft-only thumbnail not yet published, ProductPreset thumbnails,
// hotspot media) — across both draft and published snapshots.
export async function computeAssetUsageRows(client = prisma) {
  const relationSelect = Object.fromEntries(
    RELATION_TYPES.map(([relation]) => [relation, assetReferenceInclude[relation]]),
  );
  const assets = await client.asset.findMany({ select: { id: true, ...relationSelect } });
  const knownAssetIds = new Set(assets.map((asset) => asset.id));

  const rows = [];
  for (const asset of assets) {
    for (const [relation, refType] of RELATION_TYPES) {
      for (const item of asset[relation] ?? []) {
        rows.push({ assetId: asset.id, refType, refId: item.id, refLabel: labelFor(item) });
      }
    }
  }

  // buildExtraAssetReferenceMap() resolves JSON-embedded `assetId`s without
  // checking they still point at a live Asset row (harmless for its
  // original use — assertAssetCanBeDeleted only ever looks up an id that
  // already exists) — but AssetUsage.assetId is a real FK, so a stale
  // gallery/thumbnail reference left over from a since-deleted asset must
  // be dropped here rather than fail the whole batch.
  const extraMap = await buildExtraAssetReferenceMap(client);
  for (const [assetId, refs] of extraMap) {
    if (!knownAssetIds.has(assetId)) continue;
    for (const ref of refs) {
      rows.push({ assetId, refType: ref.type, refId: ref.id, refLabel: ref.name ?? null });
    }
  }

  return dedupeRows(rows);
}

// Idempotent, dry-run-capable: computes the current usage set and inserts
// whatever isn't already stored (`skipDuplicates` against the
// `(assetId, refType, refId)` unique constraint) — running this twice in a
// row inserts 0 rows the second time.
export async function backfillAssetUsageProjection({ client = prisma, dryRun = true } = {}) {
  const rows = await computeAssetUsageRows(client);
  if (dryRun) return { computed: rows.length, inserted: 0 };
  const result = await client.assetUsage.createMany({ data: rows, skipDuplicates: true });
  return { computed: rows.length, inserted: result.count };
}

// Compares the stored projection against a fresh live computation.
// Read-only by default (`repair: false`): reports `missing` (a live
// reference with no projection row) and `stale` (a projection row whose
// reference no longer exists — e.g. unpublished, deleted, or edited away).
// `repair: true` additionally inserts the missing rows and deletes the
// stale ones in the same call.
export async function reconcileAssetUsageProjection({ client = prisma, repair = false } = {}) {
  const [liveRows, storedRows] = await Promise.all([
    computeAssetUsageRows(client),
    client.assetUsage.findMany({ select: { id: true, assetId: true, refType: true, refId: true } }),
  ]);

  const liveKeys = new Set(liveRows.map(rowKey));
  const storedKeys = new Set(storedRows.map(rowKey));

  const missing = liveRows.filter((row) => !storedKeys.has(rowKey(row)));
  const stale = storedRows.filter((row) => !liveKeys.has(rowKey(row)));

  if (repair) {
    if (missing.length > 0) await client.assetUsage.createMany({ data: missing, skipDuplicates: true });
    if (stale.length > 0) await client.assetUsage.deleteMany({ where: { id: { in: stale.map((row) => row.id) } } });
  }

  return { matched: liveRows.length - missing.length, missing, stale, repaired: repair };
}
