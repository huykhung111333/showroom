// Advisory content-duplicate detection.
//
// The signal is the R2 ETag captured into `metadata.etag` at validation time
// (assetService.js inspectAsset). For the direct single-PUT presigned uploads
// this app uses, that ETag is a reliable fingerprint of the object bytes — but
// it is NOT a cryptographic checksum and this app's contract does not prove it
// is always MD5, so a match here means "very likely the same file", not proof.
// `sizeBytes` equality is an extra cheap guard against a fingerprint collision.
//
// Matching is intentionally scoped to EXACT organization ownership (null↔null
// for system-owned assets, or the exact organizationId otherwise). We never
// reuse `resourceScopeWhere` here: that helper ORs in shared/system assets for
// org actors, and surfacing another owner's asset as a "duplicate" would leak
// across the tenant boundary. Dedup must stay inside the uploader's own scope.

// The ETag is compared exactly on the already-quote-stripped value produced by
// the storage provider's inspect(). We deliberately do not lowercase/normalize
// further: R2 returns lowercase hex, and adding normalization now would make
// freshly-normalized values disagree with historical rows we cannot backfill.
export function extractEtag(asset) {
  const etag = asset?.metadata?.etag;
  return typeof etag === "string" && etag.length > 0 ? etag : null;
}

export async function findPotentialDuplicateAssets(
  client,
  { organizationId = null, kind, etag, sizeBytes, excludeId } = {},
) {
  if (!etag || !kind) return [];

  const matches = await client.asset.findMany({
    where: {
      kind,
      status: "READY",
      deletedAt: null,
      organizationId,
      ...(excludeId ? { id: { not: excludeId } } : {}),
      ...(sizeBytes != null ? { sizeBytes } : {}),
      metadata: { path: ["etag"], equals: etag },
    },
    select: {
      id: true,
      key: true,
      createdAt: true,
      tags: { select: { tag: true } },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });

  return matches.map((asset) => ({
    id: asset.id,
    key: asset.key,
    createdAt: asset.createdAt,
    tags: asset.tags.map((item) => item.tag),
  }));
}

export const DUPLICATE_SCAN_DEFAULT_LIMIT = 500;
export const DUPLICATE_SCAN_MAX_LIMIT = 2000;

// Library-wide advisory scan. Prisma cannot groupBy a JSON path, so we page a
// bounded window of assets and group in memory. The window is EXACT-ownership
// scoped (same rationale as findPotentialDuplicateAssets), so members can never
// straddle a tenant boundary. `take: limit + 1` lets us report `truncated`
// precisely even when the row count equals the cap; when truncated, a duplicate
// pair split across the cap boundary can be missed — this is a known advisory
// limitation, surfaced via the flag rather than hidden.
export async function scanDuplicateAssets(client, { organizationId = null, limit = DUPLICATE_SCAN_DEFAULT_LIMIT } = {}) {
  const assets = await client.asset.findMany({
    where: { organizationId, status: "READY", deletedAt: null },
    select: { id: true, key: true, kind: true, sizeBytes: true, metadata: true, createdAt: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: limit + 1,
  });

  const truncated = assets.length > limit;
  const scanned = truncated ? assets.slice(0, limit) : assets;

  const buckets = new Map();
  for (const asset of scanned) {
    const etag = extractEtag(asset);
    if (!etag) continue;
    const bucketKey = `${asset.kind} ${asset.sizeBytes ?? ""} ${etag}`;
    const member = { id: asset.id, key: asset.key, createdAt: asset.createdAt };
    const existing = buckets.get(bucketKey);
    if (existing) existing.members.push(member);
    else buckets.set(bucketKey, { kind: asset.kind, sizeBytes: asset.sizeBytes, etag, members: [member] });
  }

  const groups = [];
  for (const bucket of buckets.values()) {
    if (bucket.members.length < 2) continue;
    groups.push({
      kind: bucket.kind,
      sizeBytes: bucket.sizeBytes == null ? null : Number(bucket.sizeBytes),
      etag: bucket.etag,
      count: bucket.members.length,
      members: bucket.members,
    });
  }

  return { groups, scannedCount: scanned.length, truncated };
}
