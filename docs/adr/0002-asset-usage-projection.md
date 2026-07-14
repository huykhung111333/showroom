# ADR 0002 — AssetUsage projection

- Status: Proposed (2026-07-13)
- Related plan task: T17 (`tasks/plan-source-audit-remediation.md`), accepted decision #10
- Depends on: T16 (list no longer full-scans), ADR 0001 (snapshot contract)

## Context

Asset references live in two places today:

- Prisma relations for a few first-class links (model, thumbnail, HDR,
  placement, template).
- **Inside JSON snapshots** for everything else (gallery items, hotspot media,
  showroom placement/media), which are not indexable.

`buildExtraAssetReferenceMap()` answers "what references this asset?" by
scanning every draft + published Product/Showroom snapshot and parsing JSON in
Node — `O(all content)` per call. T16 already removed it from the asset list
(relational refs only there), but the asset **detail** view and the **delete
guard** still pay that full scan, and it will not scale past tens of thousands
of assets/content rows.

## Decision

Introduce an indexable `AssetUsage` projection: one row per (asset, referencing
target, usage), maintained transactionally alongside the content it mirrors.

### Schema

```
model AssetUsage {
  id             String   @id @default(cuid())
  assetId        String
  targetType     String   // "PRODUCT" | "SHOWROOM" | "ENVIRONMENT" | "PRESET"
  targetId       String
  usageType      String   // "MODEL" | "THUMBNAIL" | "GALLERY" | "HOTSPOT_MEDIA" | "PLACEMENT" | "HDR"
  snapshotKind   String   // "DRAFT" | "PUBLISHED" | "RELATIONAL"
  organizationId String?  // denormalized owner of the target, for scoped queries
  updatedAt      DateTime @updatedAt

  @@unique([assetId, targetType, targetId, usageType, snapshotKind])
  @@index([assetId])
  @@index([targetType, targetId])
  @@index([organizationId])
}
```

### Consistency (accepted decision #10)

- The projection is updated **synchronously in the same PostgreSQL transaction**
  as the save/publish/delete-relevant mutation. Reference extraction reuses the
  per-entity collectors from ADR 0001, so the projection can never disagree with
  the snapshot it was written from within a committed transaction.
- A snapshot write replaces that target+snapshotKind's `AssetUsage` rows
  (delete-then-insert scoped to `targetId`+`snapshotKind`) so removed references
  disappear.

### Rollout order (each its own slice/PR)

1. **Schema + migration** (additive; table empty).
2. **Backfill command** — idempotent: rebuild `AssetUsage` from current
   snapshots + relations. Safe to re-run.
3. **Write path** — hook the collectors into product/showroom save, publish,
   revert, and the relational replace endpoints, all inside their existing
   transactions.
4. **Read path** — asset detail's `referencedBy` reads `AssetUsage` (indexed)
   instead of `buildExtraAssetReferenceMap()`.
5. **Reconciliation job** — periodically diff `AssetUsage` against a fresh scan
   and report/repair drift.

### Delete guard

The delete guard is **NOT** switched to the projection as its sole source of
truth until reconciliation has proven parity over time (accepted decision #10).
Until then it keeps using the authoritative scan (or runs both and blocks on
either), so a stale projection can never allow deleting a referenced asset.

## Consequences

- Asset detail/delete reference lookups become indexed (`O(refs of one asset)`)
  instead of `O(all content)`.
- Adds write cost to every content mutation (bounded: proportional to that one
  target's reference count) and a reconciliation job to own.
- No representation is removed until parity is proven — the JSON snapshots
  remain the source the projection is derived from (ADR 0001).

## Status / gating

This ADR is Proposed. Implementation is intentionally **not** started in the
same change: the plan gates T17 on an approved ADR, and each rollout slice above
is a separate reviewed PR with its own tests (backfill idempotency, write-path
transaction, read-path parity, reconciliation drift detection).
